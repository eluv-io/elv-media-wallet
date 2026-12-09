import {flow, makeAutoObservable} from "mobx";
import UrlJoin from "url-join";
import {LinkTargetHash} from "@/utils/Utils.js";
import {rootStore} from "@/stores/index.js";

class MediaStore {
  displayedContent = [];
  sidebarContent = {};
  mediaTags = {};

  playFullVideo = false;
  multiviewMode = "multiview";
  showSidebar = true;
  selectedShowTagSidebar = false;
  showMultiviewSelectionModal = false;
  showVertical = false;
  contentEnded = false;

  // Dont want to observe entire player
  players = {};
  availablePlayers = {};

  searchResults;

  get client() {
    return this.rootStore.client;
  }

  get walletClient() {
    return this.rootStore.walletClient;
  }

  get showTagSidebar() {
    return this.selectedShowTagSidebar && this.mediaTags?.hasTags;
  }

  constructor(rootStore) {
    this.rootStore = rootStore;

    makeAutoObservable(
      this,
      { players: false }
    );

    this.Log = this.rootStore.Log;
    this.LoadResource = this.rootStore.LoadResource;
  }

  Reset() {
    this.displayedContent = [];
    this.sidebarContent = {};
    this.mediaTags = {};
    this.showVertical = false;
    this.playFullVideo = false;
    this.showSidebar = true;
    this.selectedShowTagSidebar = false;
    this.showMultiviewSelectionModal = false;
    this.contentEnded = false;

    // TODO: Remove
    this.client.ResetRegion();
  }

  SetDisplayedContent(displayedContent) {
    this.displayedContent = displayedContent;
  }

  SetSidebarContent(sidebarContent) {
    this.sidebarContent = sidebarContent;
  }

  SetMultiviewMode(mode) {
    this.multiviewMode = mode;
  }

  SetShowSidebar(show) {
    this.showSidebar = show;
  }

  SetShowTagSidebar(show) {
    this.selectedShowTagSidebar = show;
  }

  SetShowMultiviewSelectionModal(show) {
    this.showMultiviewSelectionModal = show;
  }

  SetContentEnded(ended) {
    this.contentEnded = ended;
  }

  SetShowVertical(showVertical) {
    this.showVertical = showVertical;

    if(!showVertical) {
      // TODO: Remove
      this.client.ResetRegion();
    }
  }

  SetPlayFullVideo(playFullVideo) {
    this.playFullVideo = playFullVideo;
  }

  SetPlayer({objectId, player, ready}) {
    this.players[objectId] = player;
    this.availablePlayers[objectId] = `${player.id}-${ready || false}`;
  }

  ClearPlayer({objectId}) {
    delete this.players[objectId];
    delete this.availablePlayers[objectId];
  }

  SetSearchResults(searchResults) {
    this.searchResults = searchResults;
  }

  ClearSearchResults() {
    this.searchResults = undefined;
  }

  /* Tags */

  LoadMediaTags = flow(function * ({objectId, versionHash, compositionKey, offering, clipStart, clipEnd}) {
    if(versionHash) {
      objectId = this.client.utils.DecodeVersionHash(versionHash).objectId;
    }

    const key = `${objectId}-${compositionKey}-${offering}-${clipStart}-${clipEnd}`;

    if(this.mediaTags?.key !== key) {
      this.mediaTags = {};
    }

    this.mediaTags = yield this.LoadResource({
      key: "MediaTags",
      ttlSeconds: 60,
      id: key,
      Load: async () => {
        const {tracks} = await this.QueryAIAPI({
          objectId,
          path: UrlJoin("/tagstore", objectId, "tracks"),
          format: "JSON"
        });

        const clippingParams = !clipStart && !clipEnd ? {} :
          {
            end_time_gte: Math.floor((clipStart || 0) * 1000),
            start_time_lte: Math.ceil(clipEnd * 1000)
          };

        const formattedTrack = tracks.find(track => track.name === "game_events_all_events_beautified") ;
        const singleTrack = tracks.find(track => track.name.startsWith("game_events_all") && track.name.includes("single_track"));
        const playByPlayTracks =
          formattedTrack ? [formattedTrack] :
            singleTrack ? [singleTrack] :
              tracks.filter(track => track.name.startsWith("game_events_all"));

        let playByPlayTags = (await this.client.utils.LimitedMap(
          5,
          playByPlayTracks,
          async ({name}) => (
            await this.QueryAIAPI({
              objectId,
              path: UrlJoin("/tagstore", objectId, "compositions", "tags"),
              queryParams: {
                channel_key: compositionKey,
                offering_key: compositionKey ? undefined : offering || "",
                limit: 1000000,
                track: name,
                ...clippingParams
              },
              format: "JSON"
            })
          ).tags || []
        ))
          .filter(tags => tags)
          .flat()
          .map(tag => ({
            ...tag,
            start_time: Math.max(0, (tag.start_time / 1000) - (clipStart || 0)),
            end_time: (tag.end_time / 1000) - (clipStart || 0)
          }))
          .sort((a, b) => a.start_time < b.start_time ? -1 : 1);

        if(formattedTrack) {
          // CSV
          playByPlayTags = playByPlayTags
            .map(tag => {
              try {
                const [action1, action2, player, team] = tag?.tag?.split(",").map(token => token.trim()) || [];

                return {
                  ...tag,
                  tag:
                    [
                      `${[action1, action2].filter(a => a).join(" ").trim()}`,
                      `${[player, team].filter(a => a).join(" - ").trim()}`
                    ]
                      .filter(item => item)
                      .join(" - ").toUpperCase()
                };
              } catch(error) {
                this.Log(`Error parsing tag ${JSON.stringify(tag)}`, true);
                this.Log(error, true);
              }
            });
        }

        let transcriptionTags = [];
        if(tracks.find(track => track.name === "auto_captions")) {
          transcriptionTags = (await this.QueryAIAPI({
            objectId,
            path: compositionKey ?
              UrlJoin("/tagstore", objectId, "compositions", "tags") :
              UrlJoin("/tagstore", objectId, "tags"),
            queryParams: {
              channel_key: compositionKey,
              offering_key: offering,
              limit: 1000000,
              track: "auto_captions",
              ...clippingParams
            },
            format: "JSON"
          })).tags
            ?.sort((a, b) => a.start_time < b.start_time ? -1 : 1)
            ?.map(tag => ({
              ...tag,
              start_time: Math.max(0, (tag.start_time / 1000) - (clipStart || 0)),
              end_time: (tag.end_time / 1000) - (clipStart || 0)
            })) || [];
        }

        let chapterTags = [];
        if(tracks.find(track => track.name === "chapter")) {
          chapterTags = (await this.QueryAIAPI({
            objectId,
            path: compositionKey ?
              UrlJoin("/tagstore", objectId, "compositions", "tags") :
              UrlJoin("/tagstore", objectId, "tags"),
            queryParams: {
              channel_key: compositionKey,
              offering_key: offering,
              limit: 1000000,
              track: "chapter",
              ...clippingParams
            },
            format: "JSON"
          })).tags
            ?.sort((a, b) => a.start_time < b.start_time ? -1 : 1)
            ?.map(tag => ({
              ...tag,
              start_time: Math.max(0, (tag.start_time / 1000) - (clipStart || 0)),
              end_time: (tag.end_time / 1000) - (clipStart || 0)
            }))
            ?.map((chapter, index, chapters) => ({
              ...chapter,
              // Ensure chapter tags are contiguous
              end_time: (chapters[index + 1] || {}).start_time || chapter.end_time
            })) || [];
        }

        let tracksMap = {};
        tracks.forEach(track =>
          tracksMap[track.name] = track
        );

        return {
          key,
          hasTags: transcriptionTags.length > 0 || chapterTags.length > 0 || playByPlayTags.length > 0,
          hasTranscription: transcriptionTags.length > 0,
          hasPlayByPlay: playByPlayTags.length > 0,
          hasChapters: chapterTags.length > 0,
          tracks: tracksMap,
          transcriptionTags,
          playByPlayTags,
          chapterTags
        };
      }
    });
  });

  QueryAIAPI = flow(function * ({
    server="ai",
    method="GET",
    path,
    objectId,
    queryParams={},
    body,
    stringifyBody=true,
    authTokenInBody=false,
    headers={},
    format="json",
    allowStatus=[],
  }) {
    const url = new URL(`https://${server}.contentfabric.io/`);
    url.pathname = path;

    Object.keys(queryParams).forEach(key =>
      typeof queryParams[key] !== "undefined" && url.searchParams.set(key, queryParams[key])
    );

    const authToken =
      this.rootStore.authToken ||
      new URL(yield this.client.FabricUrl({
        versionHash: yield this.client.LatestVersionHash({objectId}),
        channelAuth: true
      })).searchParams.get("authorization");

    url.searchParams.set("authorization", authToken);

    if(authTokenInBody) {
      body.append ?
        body.append("authorization", authToken) :
        body.authorization = authToken;
    }

    if(body && stringifyBody) {
      body = JSON.stringify(body);
    }

    const response = yield fetch(
      url,
      {
        method,
        headers,
        body
      }
    );

    if(response.status >= 400 && !allowStatus.includes(response.status)) {
      throw response;
    }

    if(response.status === 204) {
      return;
    }

    return !format ? response :
      yield this.client.utils.ResponseToFormat(format, response);
  });

  CreateEmbedUrl = flow(function * ({
    mediaItem,
    title,
    vertical,
    clipStart,
    clipEnd,
    shorten=false
  }) {
    let objectId = this.client.utils.DecodeVersionHash(LinkTargetHash(mediaItem.media_link["/"]))?.objectId;

    if(vertical) {
      try {
        // Check for special vertical link
        const verticalLink = yield this.client.ContentObjectMetadata({
          versionHash: yield this.client.LatestVersionHash({objectId}),
          metadataSubtree: "public/asset_metadata/sources/vertical",
          resolveLinks: false
        });

        if(verticalLink) {
          const versionHash = LinkTargetHash(verticalLink);
          objectId = rootStore.client.utils.DecodeVersionHash(versionHash).objectId;
        }
      } catch(error) {
        console.error("Failed to fetch vertical link:");
        console.error(error);
      }
    }

    let options = {
      autoplay: true,
    };

    if(mediaItem.offerings?.length > 0) {
      options.offerings = mediaItem.offerings;
    }

    if(
      !mediaItem.live_video &&
      mediaItem.media_link_info.type !== "composition" &&
      mediaItem.media_link_info.clip_start_time ||
      mediaItem.media_link_info.clip_end_time ||
      clipStart ||
      clipEnd
    ) {
      options.clipStart = (mediaItem.media_link_info.clip_start_time || 0) + (clipStart || 0);
      options.clipEnd = clipEnd ?
        (mediaItem.media_link_info.clip_end_time || 0) + (clipEnd || 0) :
        (mediaItem.media_link_info.clip_end_time || 999999);
    }

    let url = new URL(
      yield this.client.EmbedUrl({
        objectId,
        options
      })
    );

    if(mediaItem.media_link_info.type === "composition") {
      url.searchParams.delete("off");
      url.searchParams.set("ch", mediaItem.media_link_info?.composition_key);
    }

    url.searchParams.set("vc", "");

    url.searchParams.set("ttl", this.client.utils.B64(title || mediaItem.title));

    if(vertical) {
      url.searchParams.set("v", "");
    }

    if(shorten) {
      url = yield this.rootStore.CreateShortURL(url.toString());
    }

    return url.toString();
  });

}

export default MediaStore;

