import CommonStyles from "@/assets/stylesheets/media_properties/common.module.scss";

import React, {forwardRef, useEffect, useRef, useState} from "react";
import {LinkTargetHash} from "@/utils/Utils";
import {rootStore, mediaPropertyStore, mediaStore} from "@/stores";
import {EluvioPlayerParameters, InitializeEluvioPlayer} from "@eluvio/elv-player-js/lib/index";
import ImageIcon from "@/components/common/ImageIcon";

import XIcon from "@/assets/icons/x.svg";

const S = (...classes) => classes.map(c => CommonStyles[c] || "").join(" ");

const Video = forwardRef(function VideoComponent({
  objectId,
  versionHash,
  link,
  linkInfo,
  contentInfo={},
  playerOptions={},
  playoutParameters={},
  ignoreClipping=false,
  posterImage,
  isLive,
  callback,
  readyCallback,
  errorCallback,
  endCallback,
  settingsUpdateCallback,
  hideControls,
  showTitle,
  showVertical=false,
  mute,
  saveSettings=false,
  noReactiveMute=false,
  autoAspectRatio=true,
  mediaPropertySlugOrId,
  mediaItemId,
  saveProgress=false,
  onClick,
  onClose,
  className="",
  containerProps
}, ref) {
  const [contentHash, setContentHash] = useState(undefined);
  const [videoDimensions, setVideoDimensions] = useState(undefined);
  const [player, setPlayer] = useState(undefined);
  const [reloadKey, setReloadKey] = useState(0);
  const [settingsUpdateKey, setSettingsUpdateKey] = useState(0);

  const targetRef = useRef();
  const contentId = contentHash && mediaPropertyStore.client.utils.DecodeVersionHash(contentHash).objectId;

  useEffect(() => {
    if(!saveSettings || !player) { return; }

    localStorage.setItem("video-settings", JSON.stringify({muted: player.controls.IsMuted()}));
  }, [saveSettings, settingsUpdateKey, !!player]);

  useEffect(() => {
    objectId = objectId || link?.objectId;
    if(link) {
      versionHash = LinkTargetHash(link);
    }

    if(!versionHash && !objectId) { return; }

    (async () => {
      if(showVertical) {
        try {
          // Check for special vertical link
          const verticalLink = await rootStore.client.ContentObjectMetadata({
            versionHash,
            metadataSubtree: "public/asset_metadata/sources/vertical",
            resolveLinks: false
          });

          if(verticalLink) {
            versionHash = LinkTargetHash(verticalLink);
            objectId = rootStore.client.utils.DecodeVersionHash(versionHash).objectId;
          }
        } catch(error) {
          console.error("Failed to fetch vertical link:");
          console.error(error);
        }
      }

      mediaPropertyStore.client.LatestVersionHash({versionHash, objectId})
        .then(setContentHash)
        .catch(error => {
          rootStore.Log(error, true);
          errorCallback?.(error);
        });
    })();
  }, [objectId, versionHash, link, reloadKey]);

  useEffect(() => {
    if(!targetRef || !targetRef.current || !contentHash) { return; }

    if(player) {
      try {
        player.Destroy();
        setPlayer(undefined);
      } catch(error) {
        // eslint-disable-next-line no-console
        console.log(error);
      }
    }

    if(linkInfo) {
      if(linkInfo.type === "composition") {
        playoutParameters.channel = linkInfo.composition_key;
      } else if(!isLive){
        playoutParameters.clipStart = linkInfo.clip_start_time;
        playoutParameters.clipEnd = linkInfo.clip_end_time;
      }
    }

    let startTime;
    if(ignoreClipping) {
      startTime = playoutParameters.clipStart;
      delete playoutParameters.clipStart;
      delete playoutParameters.clipEnd;
    }

    let startProgress = saveProgress && mediaPropertyStore.GetMediaProgress({mediaPropertySlugOrId, mediaItemId});

    if(startProgress > 0.95) {
      startProgress = 0;
    }

    if(saveSettings) {
      try {
        const savedSettings = JSON.parse(localStorage.getItem("video-settings") || "{}");

        mute = mute || savedSettings.muted;
      // eslint-disable-next-line no-unused-vars
      } catch(error) {}
    }

    InitializeEluvioPlayer(
      targetRef.current,
      {
        clientOptions: {
          client: mediaPropertyStore.client
        },
        sourceOptions: {
          contentInfo: {
            ...contentInfo,
            type: EluvioPlayerParameters.type[isLive ? "LIVE" : "VOD"],
            posterImage
          },
          playoutParameters: {
            vertical: showVertical,
            ...playoutParameters,
            versionHash: contentHash,
          },
        },
        playerOptions: {
          muted: EluvioPlayerParameters.muted[mute ? "ON" : "OFF"],
          controls: EluvioPlayerParameters.controls[hideControls === "off_with_volume_toggle" ? "OFF_WITH_VOLUME_TOGGLE" : (hideControls ? "OFF" : "AUTO_HIDE")],
          title: EluvioPlayerParameters.title[showTitle ? "ON" : "FULLSCREEN_ONLY"],
          maxBitrate: rootStore.isLocal ? 50000 : undefined,
          collectVideoAnalytics: EluvioPlayerParameters.collectVideoAnalytics[rootStore.isLocal ? "OFF" : "ON"],
          ui: EluvioPlayerParameters.ui.WEB,
          appName: mediaPropertyStore.rootStore.appId,
          backgroundColor: "black",
          autoplay: EluvioPlayerParameters.autoplay.ON,
          watermark: EluvioPlayerParameters.watermark.OFF,
          verifyContent: EluvioPlayerParameters.verifyContent.ON,
          capLevelToPlayerSize: EluvioPlayerParameters.capLevelToPlayerSize[rootStore.pageWidth <= 720 ? "ON" : "OFF"],
          dashjsOptions: {
            selectionModeForInitialTrack: "highestBitrate",
          },
          startTime,
          startProgress,
          errorCallback,
          // For live content, latest hash instead of allowing player to reload
          restartCallback: async () => {
            if(!isLive) { return false; }

            setContentHash(undefined);
            await new Promise(resolve => setTimeout(resolve, 15000));

            setReloadKey(reloadKey + 1);

            return true;
          },
          ...playerOptions
        }
      }
    ).then(player => {
      player.id = `${contentHash}-${Math.random()}`;

      mediaStore.SetPlayer({objectId: contentId, player});

      setPlayer(player);

      player.controls.RegisterVideoEventListener("canplay", event => {
        setVideoDimensions({width: event.target.videoWidth, height: event.target.videoHeight});
        readyCallback && readyCallback(player);

        mediaStore.SetPlayer({objectId: contentId, player, ready: true});
      });

      if(settingsUpdateCallback) {
        player.controls.RegisterSettingsListener(() => settingsUpdateCallback(player));
      }

      if(callback) {
        callback(player);
      }

      if(endCallback) {
        player.controls.RegisterVideoEventListener("ended", () => endCallback());
      }

      player.controls.RegisterVideoEventListener("volumechange", () => setSettingsUpdateKey(Math.random()));
    });
  }, [targetRef, contentId, ignoreClipping, showVertical]);

  useEffect(() => {
    if(!player) { return; }

    player.playerOptions.controls = EluvioPlayerParameters.controls[hideControls ? "OFF" : "AUTO_HIDE"];
    player.playerOptions.title = EluvioPlayerParameters.title[showTitle ? "ON" : "FULLSCREEN_ONLY"];
  }, [hideControls, showTitle]);

  useEffect(() => {
    if(!player || noReactiveMute) { return; }

    if(mute) {
      player.__wasMuted = player.controls.IsMuted();
      player.controls.Mute();
    } else if(!player.__wasMuted) {
      player.controls.Unmute();
    }
  }, [mute]);

  useEffect(() => {
    if(!saveProgress || isLive || !player || !mediaPropertySlugOrId || !mediaItemId) {
      return;
    }

    const SaveProgress = () => {
      const progress = player.controls.GetCurrentTime() / player.controls.GetDuration();

      if(progress && !isNaN(progress)) {
        mediaPropertyStore.SetMediaProgress({
          mediaPropertySlugOrId,
          mediaItemId,
          progress
        });
      }
    };

    const progressInterval = setInterval(SaveProgress, 10 * 1000);

    return () => {
      clearInterval(progressInterval);

      SaveProgress();
    };
  }, [player]);

  useEffect(() => {
    return () => {
      if(!player) { return; }

      try {
        player.Destroy();
      } catch(error) {
        // eslint-disable-next-line no-console
        console.log(error);
      }

      mediaStore.ClearPlayer({objectId});
    };
  }, [player]);

  return (
    <div
      {...(containerProps || {})}
      ref={ref}
      className={[S("video"), className].join(" ")}
      onClick={onClick}
      style={
        !autoAspectRatio ? containerProps?.style || {} :
          {
            ...(containerProps?.style || {}),
            aspectRatio: `${videoDimensions?.width || 16} / ${videoDimensions?.height || 9}`
          }
      }
    >
      <div ref={targetRef} />
      {
        !onClose ? null :
          <button onClick={() => onClose()} className={S("video__close")}>
            <ImageIcon icon={XIcon} />
          </button>
      }
    </div>
  );
});

export default Video;
