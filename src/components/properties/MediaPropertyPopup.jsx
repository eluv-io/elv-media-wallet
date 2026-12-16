import PropertyPageStyles from "@/assets/stylesheets/media_properties/property-page.module.scss";

import React, {useEffect, useState} from "react";

import {observer} from "mobx-react";
import {useRouteMatch} from "react-router-dom";
import {rootStore, mediaPropertyStore} from "@/stores/index.js";
import {ActionParams, LoaderImage, Modal} from "@/components/properties/Common.jsx";
import {Linkish} from "@/components/common/UIComponents.jsx";
import Video from "@/components/properties/Video.jsx";
import {EluvioPlayerParameters} from "@eluvio/elv-player-js/lib";

const S = (...classes) => classes.map(c => PropertyPageStyles[c] || "").join(" ");

const Content = observer(({popupInfo, Close, ...args}) => {
  const [videoLoaded, setVideoLoaded] = useState(false);

  let image = popupInfo.image;
  let imageHash = popupInfo.image_hash;
  if(rootStore.pageWidth < 850 && popupInfo.image_mobile){
    image = popupInfo.image_mobile;
    imageHash = popupInfo.image_mobile_hash;
  }

  let video = popupInfo.video;
  let videoInfo = popupInfo.video_info;
  if(rootStore.pageWidth < 850 && popupInfo.video_mobile){
    video = popupInfo.video_mobile;
    videoInfo = popupInfo.video_mobile_info;
  }

  return (
    <Linkish
      {...args}
      key="popup"
      onClick={() => {
        Close();
        args.onClick?.();
      }}
      className={S("popup__link")}
    >
      <div className={S("popup__content")}>
        {
          !image?.url ? null :
            <LoaderImage
              src={image?.url}
              hash={imageHash}
              className={S("popup__image", videoLoaded ? "popup__image--loaded" : "")}
            />
        }
        {
          !video ? null :
            <Video
              link={video}
              linkInfo={videoInfo}
              hideControls
              mute
              playerOptions={{
                loop: EluvioPlayerParameters.loop.ON,
                showLoader: EluvioPlayerParameters.showLoader.OFF,
                backgroundColor: "transparent"
              }}
              readyCallback={() => setVideoLoaded(true)}
              className={
                S(
                  "popup__video",
                  image?.url ? "popup__video--overlay" : "",
                  videoLoaded ? "popup__video--loaded" : ""
                )
              }
            />
        }
      </div>
    </Linkish>
  );
});

const MediaPropertyPopup = observer(() => {
  const [visible, setVisible] = useState(false);

  const match = useRouteMatch();
  const mediaProperty = mediaPropertyStore.MediaProperty({...match.params});

  const popupInfo = mediaProperty?.metadata?.popup || {};

  useEffect(() => {
    const viewed = rootStore.GetLocalStorage(`popup-viewed--${popupInfo?.campaign_key}`);
    if(!popupInfo || !popupInfo.enabled || viewed) {
      return;
    }

    if(!rootStore.showSplash) {
      setTimeout(() => setVisible(true), 2000);
    }
  }, [rootStore.showSplash]);

  if(
    !popupInfo ||
    !mediaPropertyStore.ActionVisible({
      visibility: popupInfo.visibility,
      behavior: popupInfo.behavior,
      permissions: popupInfo.permissions
    })
  ) {
    return null;
  }

  const Close = () => {
    setVisible(false);
    rootStore.SetLocalStorage(`popup-viewed--${popupInfo.campaign_key}`, "true");
  };

  return (
    <Modal
      withCloseButton
      opened={visible}
      centered
      noBackground
      onClose={Close}
      transitionProps={{
        duration: visible ? 1000 : 500,
        transition: "fade"
      }}
      bodyClassName={S("popup-container")}
      contentClassName={S("popup")}
    >
      <Content
        {...(ActionParams({action: popupInfo}))}
        key="popup"
        popupInfo={popupInfo}
        Close={Close}
      />
    </Modal>
  );
});

export default MediaPropertyPopup;
