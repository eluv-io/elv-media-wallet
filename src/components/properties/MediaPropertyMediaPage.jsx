import StyledCardStyles from "@/assets/stylesheets/media_properties/styled-cards.module.scss";
import MediaStyles from "@/assets/stylesheets/media_properties/property-media.module.scss";

import React, {useEffect, useState, useRef} from "react";
import {observer} from "mobx-react";
import { Redirect, useRouteMatch} from "react-router-dom";
import {mediaPropertyStore, mediaStore, rootStore} from "@/stores";
import ImageIcon from "@/components/common/ImageIcon";
import Countdown from "./Countdown";
import {
  MediaItemImageUrl,
  MediaItemMediaUrl,
  MediaItemScheduleInfo,
  MediaPropertyBasePath,
  MediaPropertyLink
} from "@/utils/MediaPropertyUtils";
import {Carousel, Description, ExpandableDescription, LoaderImage, Tooltip} from "@/components/properties/Common";
import Video from "./Video";
import {LinkTargetHash, SetImageUrlDimensions} from "@/utils/Utils";
import {EluvioPlayerParameters} from "@eluvio/elv-player-js/lib/index";

import {MediaPropertyPageContent} from "@/components/properties/MediaPropertyPage";
import MediaSidebar, {MediaTagSidebar, MultiviewSelectionModal} from "@/components/properties/MediaSidebar";
import {Copy, CopyableField, Linkish} from "@/components/common/UIComponents";
import {Loader, Menu, Popover, RingProgress, TextInput} from "@mantine/core";

import MediaErrorIcon from "@/assets/icons/media-error-icon.svg";
import MultiviewIcon from "@/assets/icons/media/multiview.svg";
import DownloadIcon from "@/assets/icons/download.svg";
import PlayIcon from "@/assets/icons/media/play.svg";
import ClipIcon from "@/assets/icons/media/clip.svg";
import VerticalIcon from "@/assets/icons/media/vertical.svg";
import AIDescriptionIcon from "@/assets/icons/ai-description.svg?raw";
import ExitFullscreenIcon from "@/assets/icons/minimize.svg";
import ShareArrow from "@/assets/icons/share-arrow.svg";
import CopyIcon from "@/assets/icons/copy.svg";

import XIcon from "@/assets/icons/x.svg";
import UrlJoin from "url-join";

const S = (...classes) => classes.map(c => StyledCardStyles[c] || MediaStyles[c] || "").join(" ");

const HEADER_SEPARATOR = " · ";

/* Video */

const EndScreen = observer(({mediaItem, nextItem}) => {
  const match = useRouteMatch();
  const [countdown, setCountdown] = useState(5);
  const [redirect, setRedirect] = useState(false);
  const navContext = new URLSearchParams(location.search).get("ctx");

  const cardTheme = mediaPropertyStore.CardTheme({
    mediaPropertySlugOrId: match.params.mediaPropertySlugOrId,
    sectionSlugOrId: match.params.sectionSlugOrId || navContext
  })?.cardTheme;

  useEffect(() => {
    const transitionAt = Date.now() + 5.5 * 1000;

    const interval = setInterval(() => {
      const countdown = Math.floor((transitionAt - Date.now()) / 1000);

      if(countdown < 0) {
        setRedirect(true);
      }

      setCountdown(Math.max(0, countdown));
    }, 100);

    return () => clearInterval(interval);
  }, []);

  if(nextItem && redirect) {
    const linkPath = MediaPropertyLink({
      match,
      sectionItem: nextItem,
      collectionSlugOrId: nextItem?.collectionSlugOrId,
      listSlugOrId: nextItem?.listSlugOrId,
      mediaItem: nextItem?.mediaItem,
      navContext
    })?.linkPath || "";

    return <Redirect to={linkPath} />;
  }

  const display = nextItem?.mediaItem || nextItem?.display || {};
  return (
    <div style={{...(cardTheme?.css || {})}} className={S("bumper", "bumper--next")}>
      <LoaderImage
        src={mediaItem?.thumbnail_image_landscape?.url}
        hash={mediaItem?.thumbnail_image_landscape_hash}
        alt={mediaItem?.title}
        className={S("bumper__background", "bumper__background--cover")}
      />
      <div className={S("bumper__cover")} />
      {
        !display ? null :
          <div className={S("next")}>
            <div className={S("next__timer")}>
              Up Next in {countdown + 1}
            </div>
            <div className={S("next__card")}>
              <div
                onClick={() => setRedirect(true)}
                className={S("styled-card", "styled-card--no-transition", "styled-card--landscape", "next__card-image")}
              >
                <div className={S("styled-card__image-container")}>
                  <LoaderImage
                    src={display.thumbnail_image_landscape?.url}
                    hash={display.thumbnail_image_landscape_hash}
                    alt={display.title}
                    width={600}
                    className={S("styled-card__image")}
                  />
                </div>
              </div>
              <div className={S("next__card-content")}>
                <div className={S("next__card-title")}>
                  {display.title}
                </div>
                {
                  display.subtitle ? null :
                    <div className={S("next__card-subtitle")}>
                      {display.subtitle}
                    </div>
                }
              </div>
            </div>
            <div className={S("next__actions")}>
              <button
                onClick={() => mediaStore.SetContentEnded(false)}
                className={S("next__action", "next__action--cancel", "opacity-hover")}
              >
                Cancel
              </button>
              <button
                onClick={() => setRedirect(true)}
                className={S("next__action", "next__action--next", "opacity-hover")}
              >
                Play Now
              </button>
            </div>
          </div>
      }
    </div>
  );
});

const MediaVideo = observer(({
  mediaItem,
  playFullVideo,
  playerProfile,
  display,
  videoRef,
  showTitle,
  hideControls,
  allowCasting=true,
  mute,
  showVertical,
  saveSettings,
  noReactiveMute,
  capLevelToPlayerSize,
  onClick,
  onClose,
  settingsUpdateCallback,
  className="",
  containerProps
}) => {
  const match = useRouteMatch();

  let primaryMediaItem = mediaItem?.type !== "additional-view" ? mediaItem :
    mediaPropertyStore.MediaPropertyMediaItem({mediaItemSlugOrId: mediaItem.media_item_id});

  const routeMediaItem = mediaPropertyStore.MediaPropertyMediaItem({...match.params});
  const isPageMediaItem = routeMediaItem?.id === mediaItem.id;

  const mediaProperty = mediaPropertyStore.MediaProperty(match.params);
  const [scheduleInfo, setScheduleInfo] = useState(MediaItemScheduleInfo(primaryMediaItem));
  const [error, setError] = useState();
  const [loadKey, setLoadKey] = useState(0);
  const icons = (display.icons || []).filter(({icon}) => !!icon?.url);
  const page = mediaPropertyStore.MediaPropertyPage(match.params);

  useEffect(() => {
    setError(undefined);
  }, [showVertical]);

  let backgroundImage = page?.layout?.background_image?.url;
  let backgroundImageHash = page?.layout?.background_image_hash;

  if(rootStore.pageWidth <= 850 && page?.layout?.background_image_mobile?.url) {
    backgroundImage = page?.layout?.background_image_mobile?.url;
    backgroundImageHash = page?.layout?.background_image_mobile_hash;
  }

  backgroundImage = SetImageUrlDimensions({
    url: backgroundImage,
    width: rootStore.fullscreenImageWidth
  }) || backgroundImage;

  const {imageUrl, imageHash} = MediaItemImageUrl({mediaItem, display: mediaItem, aspectRatio: "square", width: rootStore.fullscreenImageWidth});

  const multiviewing =
    // Multiview
    (mediaStore.displayedContent.length > 1 && mediaStore.multiviewMode === "multiview") ||
    // Pip
    (mediaStore.displayedContent.length === 2 && hideControls);

  if(scheduleInfo.isLiveContent && !scheduleInfo.started) {
    // Upcoming - countdown
    if(rootStore.pageWidth < 850) {
      if(rootStore.pageWidth < 850 && primaryMediaItem?.countdown_background_mobile?.url) {
        backgroundImage = primaryMediaItem?.countdown_background_mobile?.url;
        backgroundImageHash = primaryMediaItem?.countdown_background_mobile_hash;
      } else if(rootStore.pageWidth < 850 && mediaProperty.metadata?.countdown_background_mobile?.url) {
        backgroundImage = mediaProperty.metadata?.countdown_background_mobile?.url;
        backgroundImageHash = mediaProperty.metadata?.countdown_background_mobile_hash;
      } else if(primaryMediaItem?.countdown_background_desktop?.url) {
        backgroundImage = primaryMediaItem?.countdown_background_desktop?.url;
        backgroundImageHash = primaryMediaItem?.countdown_background_desktop_hash;
      } else if(mediaProperty.metadata?.countdown_background_desktop?.url) {
        backgroundImage = mediaProperty.metadata?.countdown_background_desktop?.url;
        backgroundImageHash = mediaProperty.metadata?.countdown_background_desktop_hash;
      }
    }

    // Background image for countdown is either from media item, from property general settings, or the page background
    backgroundImage = SetImageUrlDimensions({
      url: backgroundImage,
      width: rootStore.fullscreenImageWidth
    }) || backgroundImage;

    return (
      <div
        {...containerProps}
        onClick={onClick}
        className={
          [
            S("media__error", "media__error--countdown", multiviewing ? "media__error--multiview" : ""),
            className
          ].join(" ")
        }
      >
        <LoaderImage
          src={backgroundImage}
          hash={backgroundImageHash}
          alt={primaryMediaItem?.thumbnail_alt_text || primaryMediaItem.title}
          className={S("media__error-image")}
        />
        <div className={S("media__error-cover")} />
        {
          icons.length === 0 ? null :
            <div className={S("media__error-content-icons")}>
              {icons.map(({icon, icon_hash, alt_text}, index) =>
                <LoaderImage
                  key={`icon-${index}`}
                  src={icon.url}
                  hash={icon_hash}
                  alt={alt_text}
                  className={S("media__error-content-icon")}
                />
              )}
            </div>
        }
        {
          (display.headers || []).length === 0 ? null :
            <div className={S("media__error-headers")}>
              {display.headers?.join?.(HEADER_SEPARATOR)}
            </div>
        }
        <div className={S("media__error-title")}>
          { display.title }
        </div>
        <Countdown
          displayTime={scheduleInfo.startTime}
          time={scheduleInfo.streamStartTime}
          OnEnded={() => setScheduleInfo(MediaItemScheduleInfo(primaryMediaItem))}
          className={S("media__countdown")}
        />
        {
          !onClose ? null :
            <button onClick={() => onClose()} className={S("media__error-close")}>
              <ImageIcon icon={XIcon} />
            </button>
        }
      </div>
    );
  }

  if(error) {
    const redirectPage = mediaProperty.metadata?.permissions?.playout_unauthorized_alternate_page_id;

    if([401, 403].includes(error?.status) && isPageMediaItem && redirectPage) {
      // If this is the primary item for this page and a redirect is set and the error is due to permissions, redirect
      return (
        <Redirect
          to={UrlJoin(MediaPropertyBasePath(match.params, {includePage: false}), redirectPage)}
        />
      );
    }

    return (
      <div onClick={onClick} className={[S("media__error", multiviewing ? "media__error--multiview" : ""), className].join(" ")} {...containerProps}>
        <ImageIcon icon={MediaErrorIcon} className={S("media__error-icon")} />
        <LoaderImage
          src={backgroundImage || imageUrl}
          hash={backgroundImageHash || imageHash}
          alt={mediaItem.thumbnail_alt_text || mediaItem.title}
          className={S("media__error-image")}
        />
        <div className={S("media__error-cover")} />
        <div className={S("media__error-message")}>
          {
            error?.permission_message ||
            (
              scheduleInfo.ended ?
                rootStore.l10n.media_properties.media.errors.ended :
                mediaProperty?.metadata?.media_not_available_message ||
                rootStore.l10n.media_properties.media.errors.default
            )
          }
        </div>
      </div>
    );
  }

  let playoutParameters = {
    offerings: mediaItem.offerings
  };

  if(mediaItem.media_link_info) {
    if(mediaItem.media_link_info.type === "composition") {
      playoutParameters.channel = mediaItem.media_link_info.composition_key;
    } else if(!mediaItem.live_video){
      playoutParameters.clipStart = mediaItem.media_link_info.clip_start_time;
      playoutParameters.clipEnd = mediaItem.media_link_info.clip_end_time;
    }
  } else if(mediaItem.clip && !mediaItem.live_video) {
    playoutParameters.clipStart = display.clip_start_time;
    playoutParameters.clipEnd = display.clip_end_time;
  }

  return (
    <Video
      key={`${loadKey}-${showVertical}`}
      ignoreClipping={playFullVideo}
      ref={videoRef}
      link={mediaItem.media_link}
      isLive={display.live_video}
      onClick={onClick}
      showTitle={showTitle}
      hideControls={hideControls || mediaItem.player_controls}
      mute={mute || mediaItem.player_muted}
      showVertical={showVertical}
      saveSettings={saveSettings}
      noReactiveMute={noReactiveMute}
      mediaPropertySlugOrId={mediaProperty.mediaPropertyId}
      mediaItemId={mediaItem.id}
      saveProgress={!mediaItem.isSearchResult}
      playoutParameters={playoutParameters}
      callback={player => mediaPropertyStore.InitializeVideoAnalytics({
        player,
        mediaPropertySlugOrId: match.params.mediaPropertySlugOrId,
        mediaItemId: mediaItem.id,
        title: display.title
      })}
      endCallback={() => {
        // Set content ended
        if(mediaStore.displayedContent.length === 1) {
          mediaStore.SetContentEnded(true);
        }
      }}
      contentInfo={{
        title: display.title,
        liveDVR: EluvioPlayerParameters.liveDVR[mediaItem.enable_dvr ? "ON" : "OFF"]
      }}
      playerOptions={{
        capLevelToPlayerSize: EluvioPlayerParameters.capLevelToPlayerSize[capLevelToPlayerSize ? "ON" : "OFF"],
        playerProfile: EluvioPlayerParameters.playerProfile[mediaItem.player_profile || playerProfile] || EluvioPlayerParameters.playerProfile.DEFAULT,
        permanentPoster: EluvioPlayerParameters.permanentPoster[mediaItem.always_show_poster ? "ON" : "OFF"],
        loop: EluvioPlayerParameters.muted[mediaItem.player_loop ? "ON" : "OFF"],
        allowCasting: EluvioPlayerParameters.allowCasting[allowCasting ? "ON" : "OFF"],
        loadChapters: EluvioPlayerParameters.loadChapters.ON,
        loadPoseOverlay: EluvioPlayerParameters.loadPoseOverlay.ON,
        showLoader: EluvioPlayerParameters.showLoader.OFF
      }}
      posterImage={
        SetImageUrlDimensions({
          url: mediaItem.poster_image?.url,
          width: mediaPropertyStore.rootStore.fullscreenImageWidth
        })
      }
      settingsUpdateCallback={player => settingsUpdateCallback?.(player)}
      onClose={onClose}
      errorCallback={async error => {
        const shouldReload = await mediaPropertyStore.MediaPropertyShouldReload(match.params);

        if(shouldReload) {
          await mediaPropertyStore.LoadMediaProperty(match.params);
          setLoadKey(loadKey + 1);
        } else {
          mediaPropertyStore.Log(error, true);
          setError(error);
        }
      }}
      className={[S("media", "media__video"), className].join(" ")}
      containerProps={containerProps}
    />
  );
});

const PIPContent = observer(({mediaInfo, showVertical}) => {
  const [menuActive, setMenuActive] = useState(false);

  if(mediaInfo.length === 0) {
    return (
      <div className={S("media-with-sidebar__video", "media", "media_video")}>
        <div className={S("media__empty")}>
          { rootStore.l10n.media_properties.media.select_media }
        </div>
      </div>
    );
  }

  const primaryMedia = mediaInfo[0];
  const secondaryMedia = mediaInfo[1];

  const primaryVideo = (
    <MediaVideo
      key={`media-${mediaStore.displayedContent[0].id}`}
      playFullVideo={mediaStore.playFullVideo}
      saveSettings
      showVertical={showVertical}
      mediaItem={primaryMedia.mediaItem}
      playerProfile={primaryMedia.playerProfile}
      display={primaryMedia.display}
      showTitle={!!secondaryMedia}
      settingsUpdateCallback={player => setMenuActive(player.controls.IsMenuVisible())}
      className={S("media-with-sidebar__video")}
    />
  );

  if(!secondaryMedia) {
    return (
      <>
        {primaryVideo}
        {
          !mediaStore.contentEnded || !mediaStore.sidebarContent?.nextItem ? null :
            <EndScreen
              mediaItem={primaryMedia.mediaItem}
              nextItem={mediaStore.sidebarContent.nextItem}
            />
        }
      </>
    );
  }

  const secondaryVideo = (
    <MediaVideo
      key={`media-${mediaStore.displayedContent[1].id}`}
      mediaItem={secondaryMedia.mediaItem}
      playerProfile={secondaryMedia.playerProfile}
      display={secondaryMedia.display}
      showTitle
      hideControls
      mute
      settingsUpdateCallback={player => setMenuActive(player.controls.IsMenuVisible())}
      onClick={() => mediaStore.SetDisplayedContent([
        mediaStore.displayedContent[1],
        mediaStore.displayedContent[0]
      ])}
      className={
        S(
          "media-with-sidebar__pip-video",
          menuActive ? "media-with-sidebar__pip-video--under-menu" : ""
        )
      }
    />
  );

  return (
    <>
      { primaryVideo }
      { secondaryVideo }
    </>
  );
});

let exitFullscreenButtonVisibilityTimeout;
const MediaVideoWithSidebar = observer(({
  mediaItem,
  display,
  showVertical,
  textContent
}) => {
  const [mediaGridRef, setMediaGridRef] = useState(undefined);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showFullscreenCloseButton, setShowFullscreenCloseButton] = useState(true);

  let streamLimit = rootStore.pageWidth > 1400 ? 16 :
    rootStore.pageWidth > 850 ? 9 : 8;

  useEffect(() => {
    clearTimeout(exitFullscreenButtonVisibilityTimeout);

    exitFullscreenButtonVisibilityTimeout = setTimeout(() => {
      setShowFullscreenCloseButton(false);
    }, 5000);
  }, [showFullscreenCloseButton]);

  useEffect(() => {
    if(window.innerWidth < 850 || window.innerHeight < 600) {
      mediaStore.SetMultiviewMode("multiview");
    }
  }, [rootStore.pageWidth, rootStore.pageHeight]);

  useEffect(() => {
    const onChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
      setShowFullscreenCloseButton(!!document.fullscreenElement);
    };

    document.addEventListener("fullscreenchange", onChange);

    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if(mediaStore.multiviewMode === "pip") {
      mediaStore.SetDisplayedContent(mediaStore.displayedContent.slice(0, 2));
    }
  }, [mediaStore.multiviewMode]);

  if(!mediaItem) { return <div className={S("media")} />; }

  const mediaInfo = mediaStore.displayedContent
    .map(item => {
      if(item.type === "additional-view") {
        const mediaItem = mediaPropertyStore.MediaPropertyMediaItem({mediaItemSlugOrId: item.mediaItemId});

        return {
          id: item.id,
          mediaItemId: item.mediaItemId,
          index: item.index,
          type: "additional-view",
          playerProfile: item.playerProfile,
          mediaItem: {
            type: "additional-view",
            media_item_id: item.mediaItemId,
            media_link: item.media_link,
            media_link_info: item.media_link_info,
            enable_dvr: mediaItem?.enable_dvr
          },
          display: {
            title: item.label
          }
        };
      } else {
        const mediaItem = mediaPropertyStore.MediaPropertyMediaItem({mediaItemSlugOrId: item.id});

        if(!mediaItem) {
          return;
        }

        const display = mediaItem.override_settings_when_viewed ? mediaItem.viewed_settings : mediaItem;

        return { id: item.id, type: "media-item", mediaItem, display };
      }
    })
    .filter(item => item)
    .slice(0, streamLimit);

  let media;
  if(mediaStore.multiviewMode === "pip") {
    media = (
      <div ref={setMediaGridRef} className={S("media-with-sidebar__media-container", isFullscreen ? "media-with-sidebar__media-container--fullscreen" : "")}>
        <PIPContent showVertical={showVertical} mediaInfo={mediaInfo} />
        {
          !isFullscreen ? null :
            <button
              onClick={() => document.exitFullscreen()}
              title="Exit Fullscreen"
              className={S("media__fullscreen-exit-button", showFullscreenCloseButton ? "media__fullscreen-exit-button--visible" : "")}
            >
              <ImageIcon icon={ExitFullscreenIcon}/>
              Exit Fullscreen
            </button>
        }
      </div>
    );
  } else {
    media = (
      <div
        onMouseMove={
          !isFullscreen ? undefined :
            () => setShowFullscreenCloseButton(true)
        }
        onClick={
          !isFullscreen ? undefined :
            () => setShowFullscreenCloseButton(true)
        }
        className={S("media-with-sidebar__media-grid-container", isFullscreen ? "media-with-sidebar__media-grid-container--fullscreen" : "", mediaInfo.length <= 1 ? "media-with-sidebar__media-grid-container--single" : "")}
      >
        <div ref={setMediaGridRef} className={S("media-with-sidebar__media-grid", `media-with-sidebar__media-grid--${mediaInfo.length}`, isFullscreen ? "media-with-sidebar__media-grid--fullscreen" : "")}>
          {
            mediaInfo.map((item, index) =>
              <MediaVideo
                key={`media-${item.id}`}
                capLevelToPlayerSize
                mute={index > 0}
                playFullVideo={mediaStore.playFullVideo && index === 0}
                saveSettings={index === 0}
                showVertical={index === 0 && showVertical}
                noReactiveMute
                mediaItem={item.mediaItem}
                playerProfile={item.playerProfile}
                display={item.display || display}
                showTitle={mediaStore.displayedContent.length > 1}
                onClose={
                  mediaInfo.length === 1 ? undefined :
                    () => {
                      mediaStore.SetDisplayedContent(
                        mediaStore.displayedContent.filter(otherItem =>
                          otherItem.type !== item.type ||
                          otherItem.id !== item.id
                        )
                      );
                    }
                }
                className={S("media-with-sidebar__video")}
                containerProps={{
                  style: { gridArea: `video-${index + 1}` }
                }}
              />
            )
          }
          {
            mediaInfo.length > 1 || !mediaStore.contentEnded || !mediaStore.sidebarContent?.nextItem ? null :
              <EndScreen
                mediaItem={
                  mediaPropertyStore.MediaPropertyMediaItem({mediaItemSlugOrId: mediaInfo[0].id}) ||
                  mediaPropertyStore.MediaPropertyMediaItem({mediaItemSlugOrId: mediaInfo[0].mediaItemId})
                }
                nextItem={mediaStore.sidebarContent.nextItem}
              />
          }
          {
            !isFullscreen ? null :
              <button
                onClick={() => document.exitFullscreen()}
                title="Exit Fullscreen"
                className={S("media__fullscreen-exit-button", showFullscreenCloseButton ? "media__fullscreen-exit-button--visible" : "")}
              >
                <ImageIcon icon={ExitFullscreenIcon}/>
                Exit Fullscreen
              </button>
          }
        </div>
      </div>
    );
  }

  return (
    <div className={S("media-with-sidebar", mediaStore.showSidebar && rootStore.pageWidth >= 850 ? "media-with-sidebar--sidebar-visible" : "media-with-sidebar--sidebar-hidden")}>
      <div className={S("media-with-sidebar__media")}>
        {media}
        {
          mediaStore.showTagSidebar && rootStore.pageWidth <= 850 ? null :
            textContent
        }
      </div>
      {
        rootStore.pageWidth < 850 && mediaStore.displayedContent.length > 1 ? null :
          mediaStore.showTagSidebar ?
            <MediaTagSidebar mediaItem={mediaItem} /> :
            <MediaSidebar
              showActions
              mediaItem={mediaItem}
              display={display}
              contentRef={mediaGridRef}
              streamLimit={streamLimit}
            />
      }
      <MultiviewSelectionModal
        streamLimit={streamLimit}
        mediaItem={mediaItem}
      />
    </div>
  );
});

/* Gallery */

const GalleryContent = observer(({galleryItem}) => {
  if(galleryItem.video) {
    return (
      <Video
        link={galleryItem.video}
        posterImage={SetImageUrlDimensions({
          url: galleryItem.poster_image?.url,
          width: mediaPropertyStore.rootStore.fullscreenImageWidth
        })}
        className={S("gallery__video")}
      />
    );
  }

  return (
    <LoaderImage
      loaderHeight="100%"
      src={galleryItem.image?.url || galleryItem.thumbnail?.url}
      hash={galleryItem.image_hash || galleryItem.thumbnail_hash}
      lazy={false}
      alt={galleryItem.title || ""}
      loaderAspectRatio={
        galleryItem.thumbnail_aspect_ratio === "Portrait" ? "2 / 3" :
          galleryItem.thumbnail_aspect_ratio === "Landscape" ? "16 / 9" : "1"
      }
      className={S("gallery__image")}
    />
  );
});

const MediaGallery = observer(({mediaItem}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [contentHeight, setContentHeight] = useState("var(--property-full-content-height)");
  const textRef = useRef();
  const carouselRef = useRef();

  useEffect(() => {
    const CalcContentHeight = () => `calc(var(--property-full-content-height) - 80px - ${carouselRef?.current?.getBoundingClientRect?.().height || 0}px - ${textRef?.current?.getBoundingClientRect?.().height || 0}px)`;
    setContentHeight(CalcContentHeight());
    setTimeout(() => {
      setContentHeight(CalcContentHeight());
    }, 15);
  }, [textRef, carouselRef, activeIndex]);

  if(!mediaItem || !mediaItem.gallery) { return null; }

  const activeItem = mediaItem.gallery[activeIndex];

  if(!activeItem) { return null; }

  return (
    <div className={S("media", "gallery")}>
      <div key={`gallery-content-${activeItem.id}`} style={{height: contentHeight}} className={S("gallery__content")}>
        <GalleryContent galleryItem={activeItem} />
      </div>
      <div key={`gallery-text-${activeItem.id}`} ref={textRef} className={S("gallery__text")}>
        {
          !activeItem.title ? null :
            <h1 className={S("gallery__title")}>{ activeItem.title }</h1>
        }
        {
          !activeItem.subtitle ? null :
            <h2 className={S("gallery__subtitle")}>{ activeItem.subtitle }</h2>
        }
        {
          !activeItem.description ? null :
            <div className={S("gallery__description-block")}>
              <div className={S("gallery__description-placeholder")} />
              <Description expandable maxLines={3} description={activeItem.description} className={S("gallery__description")} />
            </div>
        }
      </div>
      <div ref={carouselRef} className={S("gallery__carousel-container")}>
        <Carousel
          className={S("gallery__carousel")}
          swiperOptions={{spaceBetween: 5}}
          content={mediaItem.gallery}
          UpdateActiveIndex={setActiveIndex}
          RenderSlide={({item, index, Select}) =>
            <button
              key={`slide-${item.id}`}
              onClick={Select}
              className={S("gallery__carousel-slide")}
            >
              <LoaderImage
                width={400}
                key={`gallery-item-${item.id}`}
                src={item.thumbnail?.url}
                hash={item.thumbnail_hash}
                alt={item.title || ""}
                loaderAspectRatio={
                  item.thumbnail_aspect_ratio === "Portrait" ? "2 / 3" :
                    item.thumbnail_aspect_ratio === "Landscape" ? "16 / 9" : "1"
                }
                className={S("gallery__carousel-image", index === activeIndex ? "gallery__carousel-image--active" : "")}
              />
            </button>
          }
        />
      </div>
    </div>
  );
});

const SectionNavButtons = observer(() => {
  const match = useRouteMatch();
  const searchParams = new URLSearchParams(location.search);
  const [sectionContent, setSectionContent] = useState(undefined);

  useEffect(() => {
    mediaPropertyStore.MediaPropertySectionContent({
      mediaPropertySlugOrId: match.params.mediaPropertySlugOrId,
      pageSlugOrId: match.params.pageSlugOrId,
      sectionSlugOrId: match.params.mediaListSlugOrId || match.params.sectionSlugOrId || searchParams.get("ctx"),
      mediaListSlugOrId: match.params.mediaListSlugOrId
    })
      .then(content => setSectionContent(
        content.filter(sectionItem => sectionItem.type === "media")
      ));
  }, []);

  if(!sectionContent || sectionContent?.length === 0) { return null; }

  const currentItemIndex = sectionContent.findIndex(item =>
    item.mediaItem?.id === match.params.mediaItemSlugOrId ||
    item.mediaItem?.slug === match.params.mediaItemSlugOrId
  );
  const previousItemId = currentItemIndex < 1 ? undefined :
    sectionContent[currentItemIndex - 1].mediaItem?.id;

  const nextItemId = currentItemIndex < 0 || currentItemIndex >= sectionContent.length - 1 ? undefined :
    sectionContent[currentItemIndex + 1].mediaItem?.id;

  return (
    <>
      {
        !previousItemId ? null :
          <Linkish
            className={S("media-nav-button", "media-nav-button--previous")}
            to={`${match.url.replace(match.params.mediaItemSlugOrId, previousItemId)}${searchParams.size > 0 ? `?${searchParams.toString()}` : ""}`}
          >
            Previous
          </Linkish>
      }
            {
        !nextItemId ? null :
          <Linkish
            className={S("media-nav-button", "media-nav-button--next")}
            to={`${match.url.replace(match.params.mediaItemSlugOrId, nextItemId)}${searchParams.size > 0 ? `?${searchParams.toString()}` : ""}`}
          >
            Next
          </Linkish>
      }
    </>
  );
});

const Media = observer(({
  mediaItem,
  showVertical,
  display,
  textContent
}) => {
  if(!mediaItem) { return <div className={S("media")} />; }

  if(mediaItem.media_type === "Video") {
    return (
      <MediaVideoWithSidebar
        showVertical={showVertical}
        mediaItem={mediaItem}
        display={display}
        textContent={textContent}
      />
    );
  } else if(mediaItem.media_type === "Gallery") {
    return <MediaGallery mediaItem={mediaItem} />;
  } else if(mediaItem.media_type === "Image") {
    let {imageUrl, imageHash} = MediaItemImageUrl({
      mediaItem,
      aspectRatio: mediaItem.image_aspect_ratio
    });

    if(mediaItem.image?.url) {
      imageUrl = mediaItem.image.url;
      imageHash = mediaItem.image_hash;
    }

    return (
      <div className={S("media", "image")}>
        <LoaderImage
          src={imageUrl}
          hash={imageHash}
          lazy={false}
          alt={mediaItem?.thumbnail_alt_text || mediaItem?.title}
          loaderHeight="100%"
          loaderWidth="100%"
          className={S("media__image")}
        />
        <SectionNavButtons />
      </div>
    );
  } else if(["Ebook", "HTML"].includes(mediaItem.media_type)) {
    const url = MediaItemMediaUrl(mediaItem);
    return (
      <div className={S("media", "html")}>
        <iframe
          src={url.toString()}
          allow="encrypted-media *"
          allowFullScreen
          sandbox={[
            "allow-downloads",
            "allow-scripts",
            "allow-forms",
            "allow-modals",
            "allow-pointer-lock",
            "allow-orientation-lock",
            "allow-popups",
            "allow-presentation",
            "allow-same-origin",
            "allow-downloads-without-user-activation"
          ].join(" ")}
          className={S("html__frame")}
        />
      </div>
    );
  } else {
    return (
      <div className={S("media", "unknown")} />
    );
  }
});

const CopyMenuButton = observer(({title, objectId, mediaItem}) => {
  const match = useRouteMatch();
  const [showMenu, setShowMenu] = useState(false);
  const [clipStart, setClipStart] = useState({input: "", seconds: 0});
  const [clipEnd, setClipEnd] = useState({input: "", seconds: 0});
  const [embedUrl, setEmbedUrl] = useState(false);

  const mediaProperty = mediaPropertyStore.MediaProperty(match.params);
  const customEmbedUrlDomain = mediaProperty?.metadata?.domain?.embed_url_custom_domain;
  const customPlayoutUrlDomain = mediaProperty?.metadata?.domain?.playout_url_custom_domain;

  useEffect(() => {
    setEmbedUrl(undefined);
    mediaStore.CreateEmbedUrl({
      title,
      mediaItem,
      clipStart: clipStart.seconds,
      clipEnd: clipEnd.seconds,
      vertical: mediaStore.showVertical,
      shorten: !customEmbedUrlDomain
    })
      .then(url => {
        try {
          if(customEmbedUrlDomain) {
            url = new URL(url);
            url.hostname = new URL(customEmbedUrlDomain).hostname;
          }
        } catch(error) {
          console.error(error);
        }

        setEmbedUrl(url.toString());
      });
  }, [mediaStore.showVertical, objectId, mediaItem?.id, clipStart.seconds, clipEnd.seconds]);

  if(
    !(
      mediaItem.allow_copy_embed_url ||
      mediaItem.allow_copy_playout_urls
    ) ||
    !mediaStore.availablePlayers[objectId]
  ) {
    return null;
  }

  const clippable = !mediaItem.live_video && mediaItem.media_link_info.type !== "composition";

  const ParseClipPoints = () => {
    const duration = mediaStore.players[objectId]?.controls.GetDuration();

    const ParsePart = value => {
      let parsed = parseInt(value || 0);
      return isNaN(parsed) ? 0 : Math.min(parsed, 59);
    };

    const Parse = value => {
      const parts = value.split(":").reverse();

      let seconds = ParsePart(parts[0]);
      let minutes = ParsePart(parts[1]);
      let hours = ParsePart(parts[2]);

      const totalSeconds = Math.floor(Math.min(seconds + (minutes * 60) + (hours * 60 * 60), duration));

      if(totalSeconds === 0) {
        return { seconds: 0, input: "" };
      }

      let remainder = totalSeconds;
      hours = Math.floor(totalSeconds / 3600);
      remainder -= hours * 3600;
      minutes = Math.floor(remainder / 60);
      seconds = remainder - (minutes * 60);

      return {
        seconds: totalSeconds,
        input: `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`
      };
    };

    setClipStart(Parse(clipStart.input));
    setClipEnd(Parse(clipEnd.input));
  };

  let playoutUrl = mediaStore.players[objectId]?.playoutUrl || "";
  if(playoutUrl && (clipStart.seconds || clipEnd.seconds)) {
    const start = (mediaItem.media_link_info.clip_start_time || 0) + (clipStart.seconds || 0);
    const end = clipEnd ?
      (mediaItem.media_link_info.clip_end_time || 0) + (clipEnd.seconds || 0) :
      (mediaItem.media_link_info.clip_end_time || 999999);

    playoutUrl = new URL(playoutUrl);
    playoutUrl.searchParams.set("clip_start", start);
    playoutUrl.searchParams.set("clip_end", end);
    playoutUrl = playoutUrl.toString();
  }

  if(customPlayoutUrlDomain) {
    try {
      if(customPlayoutUrlDomain) {
        playoutUrl = new URL(playoutUrl);
        playoutUrl.hostname = new URL(customPlayoutUrlDomain).hostname;
        playoutUrl = playoutUrl.toString();
      }
    } catch(error) {
      console.error(error);
    }
  }

  return (
    <Popover
      opened={showMenu}
      onChange={setShowMenu}
      position="bottom-end"
      offset={5}
      classNames={{
        dropdown: S("share")
      }}
    >
      <Popover.Target>
        <Tooltip label="Share" position="bottom" hidden={showMenu}>
          <button
            onClick={() => setShowMenu(!showMenu)}
            className={S("media-info__action", showMenu ? "media-info__action--active" : "")}
          >
            <ImageIcon icon={ShareArrow} className={S("media-info__action-icon")} />
          </button>
        </Tooltip>
      </Popover.Target>
      <Popover.Dropdown>
        <h2 className={S("share__title")}>Share</h2>
        <TextInput
          label="Streaming URL"
          value={embedUrl}
          mb="md"
          readOnly
          className={S("share__copyable-input")}
          rightSectionWidth={rootStore.pageWidth > 850 ? 90 : 50}
          rightSection={
            <button
              title="Copy"
              onClick={() => Copy(embedUrl)}
              className={S("media-info__action", "media-info__action--with-text", "share__copy-button")}
            >
              <ImageIcon icon={CopyIcon} />
              <span>Copy</span>
            </button>
          }
        />
        <TextInput
          label="Playout URL"
          value={playoutUrl}
          readOnly
          className={S("share__copyable-input")}
          rightSectionWidth={rootStore.pageWidth > 850 ? 90 : 50}
          rightSection={
            <button
              title="Copy"
              onClick={() => Copy(playoutUrl)}
              className={S("media-info__action", "media-info__action--with-text", "share__copy-button")}
            >
              <ImageIcon icon={CopyIcon} />
              <span>Copy</span>
            </button>
          }
        />
        {
          !clippable ? null :
            <div className={S("share__clip")}>
              <TextInput
                size="sm"
                label="Start From"
                placeholder="00:00:00"
                w="100%"
                value={clipStart.input}
                onBlur={() => ParseClipPoints()}
                onChange={event => setClipStart({...clipStart, input: event.target.value})}
              />
              <TextInput
                size="sm"
                label="End At"
                placeholder="00:00:00"
                w="100%"
                value={clipEnd.input}
                onBlur={() => ParseClipPoints()}
                onChange={event => setClipEnd({...clipStart, input: event.target.value})}
              />
            </div>
        }
      </Popover.Dropdown>
    </Popover>
  );
});

const DownloadButton = observer(({mediaItem, title}) => {
  const [showMenu, setShowMenu] = useState(false);
  const [status, setStatus] = useState();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if(status?.status === "completed") {
      setTimeout(() => setStatus(undefined), 1000);
    }
  }, [status]);

  if(
    mediaItem.live_video ||
    !mediaItem.allow_download ||
    !mediaItem.media_link_info?.downloadable
  ) {
    return null;
  }

  return (
    <Menu
      opened={showMenu}
      onChange={setShowMenu}
      position="bottom-end"
      offset={5}
    >
      <Menu.Target>
        <Tooltip position="bottom" label="Download" hidden={showMenu}>
          <button className={S("media-info__action", showMenu ? "media-info__action--active" : "")}>
            {
              typeof status?.progress !== "undefined" ?
                <RingProgress
                  size={19}
                  p={0}
                  thickness={2}
                  sections={[{value: status?.progress, color: "white"}]}
                /> :
                loading ?
                  <Loader size={19} color="white" /> :
                  <ImageIcon icon={DownloadIcon} className={S("media-info__action-icon")} />
            }
          </button>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
        {
          [...(mediaItem.media_link_info.representations || [])]
            .sort((a, b) => a.bitrate < b.bitrate ? 1 : -1)
            // If multiple reps of the same resolution, hide all but highest bitrate
            .filter((item, i, a) => a.findIndex(other => other.resolution === item.resolution) === i)
            .map(rep =>
              <Menu.Item
                key={`rep-${rep.string}`}
                onClick={async () => {
                  setLoading(true);
                  try {
                    await mediaPropertyStore.StartDownloadJob({
                      mediaItem,
                      filename: `${title} (${rep.resolution})`,
                      representation: rep.key,
                      SetStatus: setStatus
                    });
                  } catch(error) {
                    setStatus(undefined);
                    rootStore.Log(error, true);
                  } finally {
                    setLoading(false);
                  }

                  setShowMenu(false);
                }}
              >
                { rep.resolution }
              </Menu.Item>
            )
        }
      </Menu.Dropdown>
    </Menu>
  );
});

const MediaActions = observer(({objectId, display, mediaItem}) => {
  let actions = [];

  if(mediaStore.mediaTags?.hasTags) {
    actions.push({
      icon: AIDescriptionIcon,
      title: "In This Video",
      text: "In This Video",
      active: mediaStore.showTagSidebar,
      onClick: () => mediaStore.SetShowTagSidebar(!mediaStore.showTagSidebar)
    });
  }

  if(mediaItem.show_vertical_video === "toggle") {
    actions.push({
      icon: VerticalIcon,
      title: mediaStore.showVertical ? "Show Original Video" : "Show Vertical Video",
      active: mediaStore.showVertical,
      onClick: () => mediaStore.SetShowVertical(!mediaStore.showVertical)
    });
  }

  if(mediaItem.isSearchResult) {
    actions.push({
      icon: mediaStore.playFullVideo ? ClipIcon : PlayIcon,
      active: mediaStore.playFullVideo,
      title: mediaStore.playFullVideo ? "Play Clip" : "Play Full Length",
      onClick: () => mediaStore.SetPlayFullVideo(!mediaStore.playFullVideo)
    });
  }

  if(mediaStore.sidebarContent?.anyMultiview && rootStore.pageWidth < 850) {
    actions.push({
      icon: MultiviewIcon,
      title: "Configure Multiview",
      active: mediaStore.showMultiviewSelectionModal,
      onClick: () => mediaStore.SetShowMultiviewSelectionModal(!mediaStore.showMultiviewSelectionModal)
    });
  }

  return (
    <div className={S("media-info__actions")}>
      {
        actions.map(({icon, active, title, text, onClick}, index) =>
          <Tooltip key={`action-${index}`} label={title} position="bottom">
            <button
              title={title}
              onClick={onClick}
              className={S("media-info__action", text ? "media-info__action--with-text" : "", active ? "media-info__action--active" : "")}
            >
              <ImageIcon icon={icon} className={S("media-info__action-icon")} />
              {
                !text ? null :
                  <span>{text}</span>
              }
            </button>
          </Tooltip>
        )
      }
      <DownloadButton title={display.title} mediaItem={mediaItem}/>
      <CopyMenuButton title={display.title} objectId={objectId} mediaItem={mediaItem} />
    </div>
  );
});

let updateTimeout;
const MediaPropertyMediaPage = observer(() => {
  const [updateIndex, setUpdateIndex] = useState(0);
  const match = useRouteMatch();
  const primaryMediaItem = mediaPropertyStore.MediaPropertyMediaItem(match.params);
  const [contentElement, setContentElement] = useState();

  const mediaItem = !mediaStore.displayedContent[0] ? primaryMediaItem :
    mediaPropertyStore.MediaPropertyMediaItem({
      ...match.params,
      mediaItemSlugOrId: mediaStore.displayedContent[0].mediaItemId || mediaStore.displayedContent[0].id
    }) || primaryMediaItem;

  const context = new URLSearchParams(location.search).get("ctx");
  const page = mediaPropertyStore.MediaPropertyPage(match.params);
  const mediaHash = LinkTargetHash(mediaItem?.media_link);
  const mediaId = mediaHash && rootStore.client.utils.DecodeVersionHash(mediaHash)?.objectId;

  useEffect(() => {
    if(!mediaItem) {
      return;
    }

    mediaStore.Reset();
    mediaStore.SetDisplayedContent([{type: "media-item", id: primaryMediaItem?.id}]);

    if(context === "search" || primaryMediaItem.isSearchResult) {
      mediaStore.SetSidebarContent(mediaPropertyStore.SearchSidebarContent());
    } else {
      mediaPropertyStore.SidebarContent({
        ...match.params,
        sectionSlugOrId: match.params.sectionSlugOrId || context
      })
        .then(content => mediaStore.SetSidebarContent(content));
    }

    return () => mediaStore.Reset();
  }, [updateIndex]);

  // Set a timer for when the next upcoming item goes live, then force an update
  useEffect(() => {
    clearTimeout(updateTimeout);

    if(!mediaStore.sidebarContent.nextLiveAt) {
      return;
    }

    const next = Math.max(
      // Set min to prevent excessive reloading
      30000,
      Math.min(
        mediaStore.sidebarContent.nextLiveAt - Date.now(),
        // Set max to prevent overflow
        24 * 60 * 60 * 1000
      )
    );

    updateTimeout = setTimeout(() => {
      setUpdateIndex(updateIndex + 1);
    }, next);

    return () => clearTimeout(updateTimeout);
  }, [mediaStore.sidebarContent]);

  useEffect(() => {
    if(!mediaHash) {
      return;
    }

    const compositionKey = mediaItem.media_link_info?.composition_key;
    if(compositionKey) {
      mediaStore.LoadMediaTags({
        versionHash: mediaHash,
        compositionKey
      });
    } else if(mediaStore.players[mediaId]?.playoutInfo) {
      mediaStore.LoadMediaTags({
        versionHash: mediaHash,
        offering: mediaStore.players[mediaId].playoutInfo?.offering || "default",
        clipStart: mediaStore.playFullVideo ? undefined : mediaItem.media_link_info?.clip_start_time,
        clipEnd: mediaStore.playFullVideo ? undefined : mediaItem.media_link_info?.clip_end_time
      });
    }
  }, [mediaHash, mediaStore.availablePlayers[mediaId], mediaStore.playFullVideo]);

  if(!mediaItem) {
    return <Redirect to={rootStore.backPath}/>;
  }

  const display = mediaItem.override_settings_when_viewed ? mediaItem.viewed_settings : mediaItem;
  const hasText = !!(display.title || display.subtitle || display.headers.length > 0);
  const hasDescription = !!(display.description_rich_text || display.description);
  const sidebarAvailable = mediaStore.sidebarContent?.tabs?.length > 0 || mediaStore.mediaTags?.hasTags;
  const showDetails = (hasText || hasDescription);
  const icons = (display.icons || []).filter(({icon}) => !!icon?.url);

  const showVertical =
    mediaItem.show_vertical_video === "always" ||
    (mediaItem.show_vertical_video === "mobile" && rootStore.pageWidth < 850) ||
    (mediaItem.show_vertical_video === "toggle" && mediaStore.showVertical);

  const permissions = mediaPropertyStore.ResolvePermission({
    ...match.params,
    sectionSlugOrId: match.params.sectionSlugOrId || context
  });

  let content;
  if(!permissions.authorized) {
    const {imageUrl} = MediaItemImageUrl({
      mediaItem,
      display: mediaItem,
      aspectRatio: rootStore.pageWidth > 850 ? "landscape" : "portrait",
      width: mediaPropertyStore.rootStore.fullscreenImageWidth
    });
    content = (
      <div className={S("media-page")}>
        <div className={S("media__error", "media__error--full")}>
          <img src={imageUrl} alt={mediaItem?.thumbnail_alt_text || mediaItem?.title}
               className={S("media__error-image")}/>
          <div className={S("media__error-cover")}/>
          {
            permissions.purchaseGate ? null :
              <div className={S("media__error-message")}>
                {rootStore.l10n.media_properties.media.errors.unauthorized}
              </div>
          }
          {
            // TODO: REMOVE
            mediaItem?.objectId
          }
        </div>
      </div>
    );
  } else {
    // TODO: Remove
    const objectId = !mediaItem?.media_link?.["/"] ? null :
      mediaPropertyStore.client.utils.DecodeVersionHash(LinkTargetHash(mediaItem.media_link["/"]))?.objectId;

    const textContent = (
      <div key={`media-info-${mediaItem.id}`} className={S("media-info")}>
        <div className={S("media-info__top")}>
          <div className={S("media-info__text", "media-text")}>
            <h1 className={[S("media-text__title"), "_title"].join(" ")}>
              {
                icons.length === 0 ? null :
                  <div className={S("media-text__icons")}>
                    {icons.map(({icon, alt_text}, index) =>
                      <img
                        key={`icon-${index}`}
                        src={icon.url}
                        alt={alt_text}
                        className={S("media-text__icon")}
                      />
                    )}
                  </div>
              }
              {display.title}
            </h1>
            {
              (display.headers || []).length === 0 ? null :
                <div className={S("media-text__headers")}>
                  {display.headers?.join?.(HEADER_SEPARATOR)}
                </div>
            }
            {
              !display.subtitle ? null :
                <h2 className={S("media-text__subtitle")}>
                  {display.subtitle}
                </h2>
            }
          </div>
          <MediaActions
            display={display}
            mediaItem={mediaItem}
            objectId={objectId}
          />
        </div>
        {
          !display.description && !display.description_rich_text ? null :
            <div className={S("media-text__description-container")}>
              <ExpandableDescription
                description={display.description}
                descriptionRichText={display.description_rich_text}
                className={S("media-text__description")}
              />
            </div>
        }
        {
          EluvioConfiguration?.mode !== "staging" ? null :
            <CopyableField value={objectId} className={S("media-text__subtitle")}>
              {objectId}
            </CopyableField>
        }
      </div>
    );

    content = (
      <div
        // Don't show bottom content until main media has rendered
        ref={element => setTimeout(() => setContentElement(element), 500)}
        className={S("media-page", sidebarAvailable ? "media-page--sidebar" : (!showDetails ? "media-page--full" : !hasDescription ? "media-page--extended" : ""))}
      >
        <div className={S("media-container")}>
          <Media
            showVertical={showVertical}
            mediaItem={mediaItem}
            display={display}
            textContent={textContent}
          />
          {
            mediaItem.media_type === "Video" ? null :
              textContent
          }
        </div>
      </div>
    );
  }

  return (
    <>
      { content }
      {
        !contentElement ? null :
          <MediaPropertyPageContent
            isMediaPage
            params={match.params}
            sections={page.layout?.sections}
          />
      }
    </>
  );
});

export default MediaPropertyMediaPage;
