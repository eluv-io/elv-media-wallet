import {makeAutoObservable, flow, runInAction, toJS} from "mobx";
import MiniSearch from "minisearch";
import {
  MediaItemIsMultiviewable,
  MediaItemScheduleInfo,
  PurchaseParamsToItems
} from "@/utils/MediaPropertyUtils";
import UrlJoin from "url-join";
import {Utils} from "@eluvio/elv-client-js";
import {CardThemeProperties, DefaultCardTheme, LinkTargetHash, NFTInfo, StaticFabricUrl} from "@/utils/Utils";

class MediaPropertyStore {
  allMediaProperties;
  mediaPropertyHashes = {};
  mediaPropertyIds = {};
  mediaPropertySlugs = {};
  mediaProperties = {};
  mediaCatalogs = {};
  media = {};
  aiSearchMedia = {};
  aiSearchTrackOptions = {};
  objectIdToMediaIdsMap = {};
  permissionItems = {};
  previewPropertyId;
  previewAll = false;
  aiSearchResultMediaIds = [];
  previousSearchQueries = {};
  mediaSearchIndexes = {};
  searchMode = new URLSearchParams(location.search).get("m") || "default";
  searchOptions = {
    query: new URLSearchParams(location.search).get("q") || "",
    attributes: {},
    tags: [],
    tagSelect: {},
    tracks: {},
    mediaType: undefined,
    startDate: undefined,
    endDate: undefined,
    startTime: undefined,
    endTime: undefined
  };
  tags = [];
  _ownedItems = {};
  loadingProgress = 0;

  mediaPlayers = {};

  mediaProgress = {};

  cardThemes = {};

  videoModalInfo = {
    show: false
  };

  PERMISSION_BEHAVIORS = {
    HIDE: "hide",
    DISABLE: "disable",
    SHOW_PURCHASE: "show_purchase",
    SHOW_IF_UNAUTHORIZED: "show_if_unauthorized",
    SHOW_ALTERNATE_PAGE: "show_alternate_page"
  };

  constructor(rootStore) {
    makeAutoObservable(this);

    this.rootStore = rootStore;
    this.Log = this.rootStore.Log;
    this.LoadResource = this.rootStore.LoadResource;

    this.previewPropertyId = new URLSearchParams(location.search).get("preview") || rootStore.GetSessionStorage("preview-property");
    if(this.previewPropertyId) {
      rootStore.SetSessionStorage("preview-property", this.previewPropertyId);
    }

    this.previewAll = new URLSearchParams(location.search).has("previewAll") || rootStore.GetSessionStorage("preview-all");
    if(this.previewAll) {
      rootStore.SetSessionStorage("preview-all", true);
    }
  }

  get appId() {
    return this.rootStore.appId;
  }

  get client() {
    return this.rootStore.client;
  }

  get walletClient() {
    return this.rootStore.walletClient;
  }

  SearchSidebarContent() {
    if(!this.rootStore.mediaStore.searchResults) {
      return { tabs: [] };
    }

    const query = this.rootStore.mediaStore.searchResults.query;

    if(this.rootStore.mediaStore.searchResults.aiSearchResultMediaIds) {
      return {
        showSingleTab: true,
        tabs: [{
          title: `Search: ${query}`,
          groups: [{
            content: this.rootStore.mediaStore.searchResults.aiSearchResultMediaIds.map(id => {
              const mediaItem = this.MediaPropertyMediaItem({mediaItemSlugOrId: id});

              return {
                mediaItem,
                display: {
                  ...mediaItem
                },
                ...mediaItem,
              };
            })
          }]
        }]
      };
    }

    const groups = [...(this.rootStore.mediaStore.searchResults.groups || []), "__other"];
    return {
      showSingleTab: !!query,
      tabs: [{
        title: `Search: ${query}`,
        id: "search-tab",
        groups: groups
          .filter(group => !!this.rootStore.mediaStore.searchResults?.groupedResults[group])
          .map(group => ({
            title: group === "__other" ? "" : group,
            id: `group-${group}`,
            content: this.rootStore.mediaStore.searchResults.groupedResults[group]
              .map(({mediaItem}) => ({
                mediaItem,
                display: {
                  ...mediaItem
                },
                ...mediaItem,
              }))
          }))
      }]
    };
  }

  SidebarSequenceInfo({tabs, mediaItemSlugOrId}) {
    // Automatically switch to tab of current item
    let initialTabIndex, initialGroupIndex, initialItemIndex, nextItem, previousItem;
    for(let t = 0; t < tabs?.length || 0; t++) {
      const tab = tabs[t];
      for(let g = 0; g < tab?.groups?.length || 0; g++) {
        const group = tab?.groups?.[g];
        for(let i = 0; i < group?.content?.length || 0; i++) {
          const item = group?.content?.[i];

          if(
            item?.mediaItem?.id === mediaItemSlugOrId ||
            item?.mediaItem?.slug === mediaItemSlugOrId
          ) {
            initialTabIndex = t;
            initialGroupIndex = g;
            initialItemIndex = i;

            // Find next/previous item within group
            if(tab.sequential || group.sequential) {
              if(i > 0) {
                previousItem = group.content[i - 1];
              }

              if(i < group.content.length - 1) {
                nextItem = group.content[i + 1];
              }
            }

            // Find next/prvious item within tab
            if(tab.sequential && (!nextItem || !previousItem)) {
              if(!previousItem && g > 0) {
                const previousGroup = tab.groups[g - 1];
                previousItem = previousGroup.content.slice(-1)[0];
              }

              if(!nextItem && g < tab.groups.length -1) {
                const nextGroup = tab.groups[g + 1];
                nextItem = nextGroup.content[0];
              }
            }
          }
        }
      }
    }

    return {
      initialTabIndex,
      initialGroupIndex,
      initialItemIndex,
      previousItem,
      nextItem
    };
  }

  SidebarContent = flow(function * ({
    mediaPropertySlugOrId,
    sectionSlugOrId,
    mediaCollectionSlugOrId,
    mediaListSlugOrId,
    mediaItemSlugOrId
  }) {
    const mediaProperty = this.MediaProperty({mediaPropertySlugOrId});

    if(!mediaProperty) { return []; }

    // Inside collection or list, ignore config and build manually
    if(mediaCollectionSlugOrId) {
      const collection = this.MediaPropertyMediaItem({mediaItemSlugOrId: mediaCollectionSlugOrId});

      if(!collection) {
        return { tabs: [] };
      }

      const tabs = [{
        sequential: true,
        title: collection.title,
        groups: collection.media_lists
          .map(listId => {
            const list = this.MediaPropertyMediaItem({mediaItemSlugOrId: listId});

            if(!list) { return; }

            return {
              id: `list-${listId}`,
              type: "manual",
              title: list.title,
              content: list.media
                .map(mediaItemId => {
                  const mediaItem = this.MediaPropertyMediaItem({mediaItemSlugOrId: mediaItemId});

                  if(!mediaItem) { return; }

                  return {
                    collectionSlugOrId: mediaCollectionSlugOrId,
                    listSlugOrId: list.slug || list.id,
                    mediaItem,
                    display: {
                      ...mediaItem
                    },
                    ...mediaItem,
                  };
                })
                .filter(item => item)
            };
          })
          .filter(group => group)
      }];

      return {
        showSingleTab: true,
        tabs,
        ...(this.SidebarSequenceInfo({tabs, mediaItemSlugOrId}))
      };
    } else if(mediaListSlugOrId) {
      const list = this.MediaPropertyMediaItem({mediaItemSlugOrId: mediaListSlugOrId});

      if(!list) {
        return {tabs: []};
      }

      const tabs = [{
        sequential: true,
        groups: [{
          type: "manual",
          title: list.title,
          content: list.media
            .map(mediaItemId => {
              const mediaItem = this.MediaPropertyMediaItem({mediaItemSlugOrId: mediaItemId});

              if(!mediaItem) {
                return;
              }

              return {
                listSlugOrId: mediaListSlugOrId,
                mediaItem,
                display: {
                  ...mediaItem
                },
                ...mediaItem,
              };
            })
            .filter(item => item)
        }]
      }];

      return {
        tabs,
        ...(this.SidebarSequenceInfo({tabs, mediaItemSlugOrId}))
      };
    }

    let tabConfig = [...(mediaProperty?.metadata?.sidebar_config?.tabs || [])];

    if(tabConfig.length === 0) {
      // No sidebar configured, but media item has additional views
      // Use default config to show item + views
      const mediaItem = this.MediaPropertyMediaItem({
        mediaPropertySlugOrId: mediaPropertySlugOrId,
        sectionSlugOrId: sectionSlugOrId,
        mediaItemSlugOrId
      });

      if((mediaItem?.additional_views || []).length > 0) {
        tabConfig = [{
          groups: [{
            type: "manual",
            content: [mediaItem.id]
          }]
        }];
      }
    }

    let nextLiveAt;
    const multiviewSetting = mediaProperty?.metadata.sidebar_config?.multiview_content || "";
    const tabs = (yield Promise.all(
      tabConfig.map(async tab => ({
          ...tab,
          groups: (await Promise.all(
            tab.groups.map(async group => {
              let content, groupSectionSlugOrId;
              if(group.type === "section") {
                content = (await this.MediaPropertySectionContent({
                  mediaPropertySlugOrId,
                  sectionSlugOrId: group.section_id || sectionSlugOrId,
                  mediaListSlugOrId: !group.section_id && mediaListSlugOrId,
                  filterOptions: {contentType: "media"}
                }))
                  .map(item => item?.mediaItem)
                  .filter(item => item);

                groupSectionSlugOrId = group.section_id || sectionSlugOrId;
              } else if(group.type === "automatic") {
                const associatedCatalogIds = mediaProperty.metadata.media_catalogs;
                const media = Object.values(this.media)
                  .filter(mediaItem =>
                    associatedCatalogIds.includes(mediaItem.media_catalog_id)
                  );

                content = await this.FilteredMedia({
                  media,
                  mediaCatalogIds: associatedCatalogIds,
                  select: {
                    ...(group.select || {}),
                    content_type: "media"
                  }
                });
              } else {
                content = group.content
                  .map(mediaItemId => this.media[mediaItemId])
                  .filter(item => item);
              }

              content = content.map(item => {
                const mediaItem = item.mediaItem || item;
                const additionalViews = (mediaItem?.additional_views || [])
                  .filter(view => !!view.media_link)
                  .map((view, index) => ({...view, index}));
                const additionalViewLabel = mediaItem?.additional_views_label;

                const scheduleInfo = MediaItemScheduleInfo(mediaItem);

                if(
                  scheduleInfo.isLiveContent &&
                  !scheduleInfo.ended &&
                  !scheduleInfo.currentlyLive &&
                  scheduleInfo.startTime.getTime() > Date.now()
                ) {
                  nextLiveAt = !nextLiveAt ? scheduleInfo.startTime.getTime() :
                    Math.min(nextLiveAt, scheduleInfo.startTime.getTime());
                }

                return {
                  ...item,
                  authorized: mediaItem.authorized || item.authorized,
                  mediaItem: item.mediaItem || item,
                  display: {
                    ...(item.mediaItem || item)
                  },
                  scheduleInfo,
                  isMultiviewable: mediaItem.authorized && MediaItemIsMultiviewable({mediaItem, multiviewSetting}),
                  additional_views: additionalViews,
                  additional_views_label: additionalViewLabel
                };
              });

              return {
                ...group,
                sectionSlugOrId: groupSectionSlugOrId,
                content
              };
            }))
          )
            .filter(group => group.content?.length > 0)
      }))
    ))
      .filter(tab => tab.groups?.length > 0);

    const anyMultiview = !!tabs.find(tab =>
      !!tab.groups.find(group =>
        !!group.content.find(item =>
          item.authorized && item.isMultiviewable
        )
      )
    );

    return {
      tabs,
      nextLiveAt,
      anyMultiview,
      ...(this.SidebarSequenceInfo({tabs, mediaItemSlugOrId}))
    };
  });

  MediaPropertyIdToSlug(mediaPropertyId) {
    const propertyHash = this.mediaPropertyHashes[mediaPropertyId];

    return Object.keys(this.mediaPropertyHashes)
      .find(key =>
          key &&
          !key.startsWith("iq") &&
          this.mediaPropertyHashes[key] === propertyHash
      );
  }

  MediaPropertySlugToId(mediaPropertySlug) {
    const propertyHash = this.mediaPropertyHashes[mediaPropertySlug];

    if(mediaPropertySlug) {
      return this.client.utils.DecodeVersionHash(propertyHash)?.objectId;
    }
  }

  GetMediaPropertyAttributes({mediaPropertySlugOrId}) {
    const associatedCatalogIds = this.MediaProperty({mediaPropertySlugOrId})?.metadata.media_catalogs || [];

    let attributes = {
      "__media-type": {
        id: "__media-type",
        title: "Media Type",
        tags: ["Video", "Gallery", "Image", "Ebook"]
      },
      "__schedule": {
        id: "__schedule",
        title: "Schedule Status",
        tags: ["Live", "Upcoming", "VOD"]
      }
    };

    associatedCatalogIds.map(mediaCatalogId =>
      Object.keys(this.mediaCatalogs[mediaCatalogId]?.attributes || {})
        .forEach(attributeId => {
          const attribute = this.mediaCatalogs[mediaCatalogId].attributes[attributeId];

          if(attributes[attributeId]) {
            // Already exists, merge
            attributes[attributeId] = {
              ...attribute,
              tags: [
                ...(attribute.tags || []),
                ...(attributes[attributeId].tags || [])
              ]
                .filter((value, index, array) => array.indexOf(value) === index)
            };
          } else {
            // New
            attributes[attributeId] = {
              ...attribute
            };
          }
        })
    );

    return attributes;
  }

  SetSearchOption({field, value}) {
    this.searchOptions[field] = value;

    if(
      field === "startDate" &&
      this.searchOptions.endDate &&
      this.searchOptions.startDate > this.searchOptions.endDate
    ) {
      // Start date before end date
      this.searchOptions.endDate = new Date(this.searchOptions.startDate.getTime() + 24 * 60 * 60 * 1000);
    } else if(
      field === "endDate" &&
      this.searchOptions.startDate &&
      this.searchOptions.endDate < this.searchOptions.startDate
    ) {
      // End date before start date
      this.searchOptions.startDate = new Date(this.searchOptions.endDate.getTime() - 24 * 60 * 60 * 1000);
    }

    if(
      field === "startTime" &&
      this.searchOptions.endTime &&
      this.searchOptions.startTime > this.searchOptions.endTime
    ) {
      // Start time before end time
      this.searchOptions.endTime = new Date(this.searchOptions.startTime.getTime() + 24 * 60 * 60 * 1000);
    } else if(
      field === "endTime" &&
      this.searchOptions.startTime &&
      this.searchOptions.endTime < this.searchOptions.startTime
    ) {
      // End time before start time
      this.searchOptions.startTime = new Date(this.searchOptions.endTime.getTime() - 24 * 60 * 60 * 1000);
    }
  }

  ClearSearchOptions() {
    this.ClearAISearchResults();

    this.searchOptions = {
      query: "",
      attributes: {},
      tags: [],
      tagSelect: {},
      tracks: {},
      mediaType: null,
      startDate: null,
      endDate: null,
      startTime: null,
      endTime: null
    };
  }

  ClearAISearchResults() {
    this.aiSearchResultMediaIds = [];
  }

  ToggleAISearchMode(mode) {
    this.ClearSearchOptions();
    this.searchMode = mode;
  }

  async SearchMedia({mediaPropertySlugOrId, query, searchOptions}) {
    const mediaProperty = this.MediaProperty({mediaPropertySlugOrId});

    if(!mediaProperty) {
      return [];
    }

    searchOptions = searchOptions || this.searchOptions;

    const mediaPropertyId = mediaProperty.mediaPropertyId;

    let results;
    if(query) {
      let suggestions = this.mediaSearchIndexes[mediaPropertyId].autoSuggest(query);
      if(suggestions.length === 0) {
        suggestions = [{suggestion: query}];
      }

      // TODO: Integrate category attr
      results = suggestions
        .map(({suggestion}) => this.mediaSearchIndexes[mediaPropertyId].search(suggestion))
        .flat()
        .filter((value, index, array) => array.findIndex(({id}) => id === value.id) === index);

      if(query) {
        // Results must contain ALL tokens from the query
        // From minisearch library
        const SPACE_OR_PUNCTUATION = /[\n\r -#%-*,-/:;?@[-\]_{}\u00A0\u00A1\u00A7\u00AB\u00B6\u00B7\u00BB\u00BF\u037E\u0387\u055A-\u055F\u0589\u058A\u05BE\u05C0\u05C3\u05C6\u05F3\u05F4\u0609\u060A\u060C\u060D\u061B\u061E\u061F\u066A-\u066D\u06D4\u0700-\u070D\u07F7-\u07F9\u0830-\u083E\u085E\u0964\u0965\u0970\u09FD\u0A76\u0AF0\u0C77\u0C84\u0DF4\u0E4F\u0E5A\u0E5B\u0F04-\u0F12\u0F14\u0F3A-\u0F3D\u0F85\u0FD0-\u0FD4\u0FD9\u0FDA\u104A-\u104F\u10FB\u1360-\u1368\u1400\u166E\u1680\u169B\u169C\u16EB-\u16ED\u1735\u1736\u17D4-\u17D6\u17D8-\u17DA\u1800-\u180A\u1944\u1945\u1A1E\u1A1F\u1AA0-\u1AA6\u1AA8-\u1AAD\u1B5A-\u1B60\u1BFC-\u1BFF\u1C3B-\u1C3F\u1C7E\u1C7F\u1CC0-\u1CC7\u1CD3\u2000-\u200A\u2010-\u2029\u202F-\u2043\u2045-\u2051\u2053-\u205F\u207D\u207E\u208D\u208E\u2308-\u230B\u2329\u232A\u2768-\u2775\u27C5\u27C6\u27E6-\u27EF\u2983-\u2998\u29D8-\u29DB\u29FC\u29FD\u2CF9-\u2CFC\u2CFE\u2CFF\u2D70\u2E00-\u2E2E\u2E30-\u2E4F\u3000-\u3003\u3008-\u3011\u3014-\u301F\u3030\u303D\u30A0\u30FB\uA4FE\uA4FF\uA60D-\uA60F\uA673\uA67E\uA6F2-\uA6F7\uA874-\uA877\uA8CE\uA8CF\uA8F8-\uA8FA\uA8FC\uA92E\uA92F\uA95F\uA9C1-\uA9CD\uA9DE\uA9DF\uAA5C-\uAA5F\uAADE\uAADF\uAAF0\uAAF1\uABEB\uFD3E\uFD3F\uFE10-\uFE19\uFE30-\uFE52\uFE54-\uFE61\uFE63\uFE68\uFE6A\uFE6B\uFF01-\uFF03\uFF05-\uFF0A\uFF0C-\uFF0F\uFF1A\uFF1B\uFF1F\uFF20\uFF3B-\uFF3D\uFF3F\uFF5B\uFF5D\uFF5F-\uFF65]+/u;
        const tokens = query.toLowerCase().split(SPACE_OR_PUNCTUATION).filter(token => token);
        results = results.filter(result =>
          !tokens.find(token =>
            !result.title?.toLowerCase().includes(token) &&
            !result.catalog_title?.toLowerCase().includes(token)
          )
        );
      }

      results = results
        .map(result => ({
          ...result,
          mediaItem: this.media[result.id]
        }))
        .filter(result => result.mediaItem);
    } else {
      // All content
      const associatedCatalogIds = mediaProperty.metadata.media_catalogs || [];
      results = Object.values(this.media)
        .filter(mediaItem =>
          associatedCatalogIds.includes(mediaItem.media_catalog_id)
        )
        .map(mediaItem => ({
          id: mediaItem.id,
          catalog_title: mediaItem.catalog_title,
          title: mediaItem.title,
          score: 1.0,
          category: mediaItem.type,
          mediaItem
        }));
    }

    results = results
      .map(result => {
        return {
          ...result,
          mediaItem: {
            ...result.mediaItem,
            resolvedPermissions: this.ResolvePermission({
              mediaPropertySlugOrId,
              mediaCollectionSlugOrId: result.mediaItem.type === "collection" && result.mediaItem.id,
              mediaListSlugOrId: result.mediaItem.type === "list" && result.mediaItem.id,
              mediaItemSlugOrId: result.mediaItem.type === "media" && result.mediaItem.id,
              search: true
            })
          }
        };
      })
      .filter(result => !result?.mediaItem?.resolvedPermissions?.hide);

    // Filter
    const hasDateFilter = !!(searchOptions.startDate || searchOptions.endDate) || !!(searchOptions.startTime || searchOptions.endTime) || searchOptions.schedule;
    let select = {
      attributes: Object.keys(searchOptions.attributes || {}).filter(key => !!searchOptions.attributes[key]),
      attribute_values: searchOptions.attributes,
      tags: [
        ...Object.values(searchOptions.tagSelect || {}).filter(tag => tag)
      ],
      content_type: searchOptions.mediaType || hasDateFilter ? "media" : undefined,
      media_types: searchOptions.mediaType ? [searchOptions.mediaType] : (hasDateFilter ? ["Video"] : []) || [],
      schedule: searchOptions.schedule || (hasDateFilter ? "period" : undefined),
      start_date: searchOptions.startDate,
      end_date: searchOptions.endDate,
      start_time: searchOptions.startTime,
      end_time: searchOptions.endTime ? new Date(searchOptions.endTime.getTime() + 24 * 60 * 60 * 1000) : undefined
    };

    results = await this.FilteredMedia({
      media: results,
      select
    });

    // Arbitrary tags filtered separately because they should be match any, not all
    if(searchOptions.tags?.length > 0) {
      results = results.filter(result =>
        result.mediaItem.tags.find(tag => searchOptions.tags.includes(tag))
      );
    }

    results = results.sort((a, b) => {
      const diff = a.score - b.score;

      // Sort by score
      if(Math.abs(diff) > 0.25) {
        return diff > 0 ? -1 : 1;
      // Approximately same score, prioritize collections/lists
      } else if(a.category !== b.category) {
        if(a.category === "collection") {
          return -1;
        } else if(b.category === "collection") {
          return 1;
        } else if(a.category === "list") {
          return -1;
        }

        return 1;
      // Sort by catalog title
      } else {
        return a.catalog_title > b.catalog_title ? 1 : -1;
      }
    });

    const groupBy = mediaProperty.metadata?.search?.group_by;

    const groupedResults = this.GroupContent({content: results, groupBy});
    let groups = Object.keys(groupedResults || {}).filter(attr => attr !== "__other");
    if(groupBy === "__date") {
      const today = new Date().toISOString().split("T")[0];
      const upcoming = groups.filter(group => group >= today);
      const past = groups.filter(group => group < today);

      groups = [
        ...upcoming.sort(),
        ...past.sort().reverse()
      ];
    } else if(groupBy === "__schedule") {
      groups = ["Live", "Upcoming", "VOD", "Ended"]
        .filter(key => groups.includes(key));
    } else if(groupBy !== "__media-type") {
      const tags = this.GetMediaPropertyAttributes({mediaPropertySlugOrId})?.[groupBy]?.tags || [];

      groups = groups.sort((a, b) => {
        const indexA = tags.indexOf(a);
        const indexB = tags.indexOf(b);

        if(indexA >= 0) {
          if(indexB >= 0) {
            return indexA < indexB ? -1 : 1;
          }

          return -1;
        } else if(indexB >= 0) {
          return 1;
        }

      return a < b ? -1 : 1;
      });
    }

    return {
      results,
      groupBy,
      groupedResults,
      groups
    };
  }

  GroupContent({content, groupBy, excludePast=true}) {
    let groupedResults = {};
    content
      .filter(result => {
        if(groupBy !== "__schedule") { return true; }

        return result.mediaItem?.type === "media" && result.mediaItem?.media_type === "Video";
      })
      .filter(result => {
        if(groupBy !== "__date") { return true; }

        const {isLiveContent, ended} = MediaItemScheduleInfo(result.mediaItem);

        if(excludePast) {
          if(isLiveContent) {
            return !ended;
          }
        }

        return true;
      })
      .forEach(result => {
        let categories;
        if(result.mediaItem) {
          if(groupBy === "__media-type") {
            categories = [result.mediaItem.media_type || "__other"];
          } else if(groupBy === "__date") {
            categories = [result.mediaItem.canonical_date || "__other"];
          } else if(groupBy === "__schedule") {
            const {isLiveContent, currentlyLive, started, ended} = MediaItemScheduleInfo(result.mediaItem);
            if(!isLiveContent) {
              categories = ["VOD"];
            } else if(currentlyLive) {
              categories = ["Live"];
            } else if(!started && !ended) {
              categories = ["Upcoming"];
            } else if(started && ended) {
              categories = ["Ended"];
            } else {
              categories = ["__other"];
            }
          } else {
            categories = result.mediaItem.attributes?.[groupBy];
          }
        }

        if(!categories || !Array.isArray(categories)) {
          if(!groupedResults.__other) {
            groupedResults.__other = [];
          }

          groupedResults.__other.push(result);
        } else {
          categories.forEach(category => {
            if(!groupedResults[category]) {
              groupedResults[category] = [];
            }

            groupedResults[category].push(result);
          });
        }
      });

    return groupedResults;
  }

  MediaProperty({mediaPropertySlugOrId}) {
    const propertyId =
      this.allMediaProperties?.[mediaPropertySlugOrId]?.propertyId ||
      (this.mediaPropertyHashes?.[mediaPropertySlugOrId] && Utils.DecodeVersionHash(this.mediaPropertyHashes[mediaPropertySlugOrId]).objectId) ||
      mediaPropertySlugOrId;

    return this.mediaProperties[propertyId];
  }

  MediaPropertyPage({mediaPropertySlugOrId, pageSlugOrId="main", permissionRedirect=true}) {
    const mediaProperty = this.MediaProperty({mediaPropertySlugOrId});

    if(!mediaProperty) { return; }

    // Property level permissions - Show alternate page if not authorized option
    if(mediaProperty.permissions?.showAlternatePage) {
      pageSlugOrId = mediaProperty.permissions.alternatePageId || pageSlugOrId;
    }

    let pageId = mediaProperty.metadata.slug_map.pages[pageSlugOrId]?.page_id ||
      mediaProperty.metadata.page_ids[pageSlugOrId] ||
      pageSlugOrId;

    let page = mediaProperty.metadata.pages[pageId];

    if(!page) {
      return;
    }

    let permissions = {
      ...(page?.permissions) || {},
      authorized: true,
      behavior: page?.permissions?.behavior,
      alternatePageId: (
        page.permissions?.behavior === this.PERMISSION_BEHAVIORS.SHOW_ALTERNATE_PAGE &&
        page.permissions?.alternate_page_id
      )
    };

    if(permissionRedirect && page.permissions?.page_permissions?.length > 0) {
      const authorized = page.permissions.page_permissions.find(permissionItemId =>
        this.PermissionItem({permissionItemId})?.authorized
      );

      if(!authorized) {
        permissions = {
          authorized: false,
          behavior: page.permissions.page_permissions_behavior,
          showAlternatePage: page.permissions.page_permissions_behavior === this.PERMISSION_BEHAVIORS.SHOW_ALTERNATE_PAGE,
          alternatePageId: page.permissions.page_permissions_alternate_page_id,
          purchaseGate: page.permissions.page_permissions_behavior === this.PERMISSION_BEHAVIORS.SHOW_PURCHASE,
          secondaryPurchaseOption: page.permissions.page_permissions_secondary_market_purchase_option,
          permissionItemIds: page.permissions.page_permissions,
          cause: "Page permissions"
        };

        // Page level permissions - Show alternate page if not authorized option
        if(permissions.showAlternatePage) {
          if(permissions.alternatePageId !== pageSlugOrId) {
            return this.MediaPropertyPage({mediaPropertySlugOrId, pageSlugOrId: permissions.alternatePageId});
          } else {
            this.Log("Circular alternate page redirect for " + pageSlugOrId, true);
          }
        }
      }
    }

    return {
      ...page,
      permissions
    };
  }

  MediaPropertySection({mediaPropertySlugOrId, sectionSlugOrId, mediaListSlugOrId}) {
    const mediaProperty = this.MediaProperty({mediaPropertySlugOrId});
    const sectionId = mediaProperty.metadata.slug_map.sections[sectionSlugOrId]?.section_id || sectionSlugOrId;

    if(!mediaListSlugOrId) {
      return mediaProperty.metadata.sections[sectionId];
    } else {
      // Media list specified - treat as section with expanded list
      // TODO: Look up list by slug
      const mediaListId = mediaListSlugOrId;
      const mediaList = this.media[mediaListId];

      if(!mediaList) { return; }

      return {
        sectionId,
        mediaListId,
        mediaPropertyId: mediaProperty.mediaPropertyId,
        id: mediaListId,
        isMediaList: true,
        label: `Media List ${mediaList.label} as Section`,
        type: "manual",
        display: {
          content_display_text: "titles",
          display_format: "grid",
          aspect_ratio: mediaList.preferred_aspect_ratio,
          ...mediaList
        },
        content: [{
          label: `Media List ${mediaList.label}`,
          type: "media",
          media_id: mediaListId,
          media_type: "list",
          expand: true,
          use_media_settings: true,
          display: {}
        }]
      };
    }
  }

  MediaPropertyMediaItem({mediaItemSlugOrId}) {
    // TODO: Media slugs
    return this.media[mediaItemSlugOrId] || this.aiSearchMedia[mediaItemSlugOrId];
  }

  ResolveSectionItem({sectionId, sectionItem}) {
    // If section item should use media
    let mediaItem;
    if(sectionItem.type === "media") {
      mediaItem = this.media[sectionItem.media_id];
    }

    return {
      ...sectionItem,
      sectionId,
      mediaItem,
      display: {
        ...((sectionItem.use_media_settings && mediaItem) || sectionItem.display)
      }
    };
  }

  MediaPropertySectionContent = flow(function * ({mediaPropertySlugOrId, pageSlugOrId, sectionSlugOrId, mediaListSlugOrId, filterOptions={}}) {
    const section = this.MediaPropertySection({mediaPropertySlugOrId, sectionSlugOrId, mediaListSlugOrId});

    if(!section) { return []; }

    let content;
    if(section.type === "automatic") {
      // Automatic filter
      let mediaCatalogIds = section.select.media_catalog ?
        [section.select.media_catalog] :
        this.MediaProperty({mediaPropertySlugOrId})?.metadata?.media_catalogs || [];

      let select = { ...toJS(section.select || {}) };

      Object.keys(filterOptions.attributes || {}).forEach(attributeKey => {
        select.attributes.push(attributeKey);
        select.attribute_values[attributeKey] = filterOptions.attributes[attributeKey];
      });

      select.attributes = select.attributes.filter(key => !!select.attribute_values[key]);

      select.media_types = filterOptions.mediaType ? [filterOptions.mediaType] : select.media_types;

      if(filterOptions.schedule) {
        select.content_type = "media";
        select.media_types = ["Video"];
        select.schedule = filterOptions.schedule;
      }

      content = (
        yield this.FilteredMedia({
          media: Object.values(this.media),
          mediaCatalogIds,
          select
        })
      )
        .map(mediaItem =>
          this.ResolveSectionItem({
            sectionId: section.id,
            sectionItem: {
              isAutomaticContent: true,
              expand: false,
              id: mediaItem.id,
              media_id: mediaItem.id,
              media_type: mediaItem.type === "collection" ? "list" : "media",
              type: "media",
              use_media_settings: true,
              display: {}
            }
          })
        )
        .sort((a, b) => {
          let titleComparison = (a.display.catalog_title || a.display.title) < (b.display.catalog_title || b.display.title) ? -1 : 1;
          let scheduleComparison = 0;
          let timeComparison = 0;

          // For live comparison, regardless of direction we want live content to show first, followed by vod content
          if(a.display.live_video) {
            if(b.display.live_video) {
              timeComparison =
                a.display.start_time === b.display.start_time ? titleComparison :
                  a.display.start_time < b.display.start_time ? -1 : 1;
            } else {
              timeComparison = -1;
              scheduleComparison = -1;
            }
          } else if(b.display.live_video) {
            scheduleComparison = 1;
            timeComparison = 1;
          }

          switch(section.select.sort_order) {
            case "title_asc":
              return titleComparison;
            case "title_desc":
              return -1 * titleComparison;
            case "time_desc":
              return scheduleComparison || (-1 * timeComparison) || titleComparison;
            // "time_asc" is the default case
            default:
              return scheduleComparison || timeComparison || titleComparison;
          }
        });
    } else {
      // Manual Section
      content = section.content;

      const hasActiveFilters = Object.keys(filterOptions.attributes || {}).length > 0 || !!filterOptions.mediaType || !!filterOptions.schedule;

      if(hasActiveFilters) {
        let select = {
          attributes: [],
          attribute_values: {},
        };

        Object.keys(filterOptions.attributes || {}).forEach(attributeKey => {
          select.attributes.push(attributeKey);
          select.attribute_values[attributeKey] = filterOptions.attributes[attributeKey];
        });

        select.attributes = select.attributes.filter(key => !!select.attribute_values[key]);
        select.media_types = filterOptions.mediaType ? [filterOptions.mediaType] : [];

        if(filterOptions.schedule) {
          select.content_type = "media";
          select.media_types = ["Video"];
          select.schedule = filterOptions.schedule;
        }

        // Active filters - only applies to section items with media
        content = section.content
          .filter(sectionItem => ["collection", "list", "media"].includes(sectionItem.type));

        // Find which media matches the specified filters, then filter the section items based whether it contains matching media
        let filteredMediaIds = {};
        (yield this.FilteredMedia({
          select,
          media: content
            .map(sectionItem => this.media[sectionItem.media_id])
            .filter(mediaItem => mediaItem)
        })).forEach(mediaItem => filteredMediaIds[mediaItem.id] = true);

        content = content.filter(sectionItem => filteredMediaIds[sectionItem.media_id]);
      }

      content = (
        (content || []).map(sectionItem => {
          if(!sectionItem.expand || sectionItem.type !== "media") {
            return this.ResolveSectionItem({sectionId: section.id, sectionItem});
          }

          // Expanded collection or list
          const mediaItem = this.media[sectionItem.media_id];

          if(!mediaItem) { return; }

          return (
            (mediaItem.type === "collection" ? mediaItem.media_lists : mediaItem.media).map(subMediaItemId =>
              this.ResolveSectionItem({
                sectionId: section.id,
                sectionItem: {
                  isExpandedMediaItem: true,
                  expand: false,
                  id: subMediaItemId,
                  media_id: subMediaItemId,
                  media_type: mediaItem.type === "collection" ? "list" : "media",
                  type: "media",
                  use_media_settings: true,
                  display: {}
                }
              })
            )
          );
        })
          .flat()
          .filter(sectionItem => sectionItem)
      );
    }

    return content
      .map(sectionItem => ({
        ...sectionItem,
        resolvedPermissions: this.ResolvePermission({
          mediaPropertySlugOrId,
          pageSlugOrId,
          sectionSlugOrId,
          sectionItemId: sectionItem.id,
          mediaListSlugOrId,
          mediaItemSlugOrId: sectionItem.mediaItem?.id
        })
      }))
      .filter(sectionItem => sectionItem.resolvedPermissions.authorized || !sectionItem.resolvedPermissions.hide);
  });

  FilteredMedia = flow(function * ({media, mediaCatalogIds, select}) {
    if(select.media_catalog) {
      mediaCatalogIds = [select.media_catalog];
    }

    const now = new Date();
    let filteredMedia = media.filter(mediaItem => {
      mediaItem = mediaItem?.mediaItem || mediaItem;

      // Media catalog
      if(mediaCatalogIds && mediaCatalogIds.length > 0 && !mediaCatalogIds.includes(mediaItem.media_catalog_id)) {
        return false;
      }

      // Content type
      if(select.content_type && select.content_type !== mediaItem.type) {
        return false;
      }

      // Media type
      if(select.media_types?.length > 0 && !select.media_types.includes(mediaItem.media_type)) {
        return false;
      }

      // Inaccessible
      if(!mediaItem.public && mediaItem.permissions.length === 0) {
        return false;
      }

      const scheduleFiltersActive =
        select.content_type === "media" &&
        (select.media_types.length === 0 || (select.media_types.length === 1 && select.media_types[0] === "Video"));

      if(
        scheduleFiltersActive &&
        select.date &&
        (!mediaItem.date || mediaItem.date.split("T")[0] !== select.date.split("T")[0])
      ) {
        return false;
      }

      // Schedule filter
      // Only videos can be filtered by schedule
      if(scheduleFiltersActive && select.schedule === "period" && (select.start_date || select.end_date) && mediaItem.date) {
        if(mediaItem.media_type !== "Video") {
          return false;
        }

        const date = mediaItem.date.split("T")[0];

        if(select.start_date && date < new Date(select.start_date).toISOString().split("T")[0]) {
          return false;
        }

        if(select.end_date && date > new Date(select.end_date).toISOString().split("T")[0]) {
          return false;
        }
      } else if(
        scheduleFiltersActive &&
        select.schedule
      ) {
        if(mediaItem.media_type !== "Video") {
          // Not a video type, or live video but filter is VOD
          return false;
        } else {
          // Check schedule
          const startTime = mediaItem.start_time && new Date(mediaItem.start_time);
          const endTime = mediaItem.end_time && new Date(mediaItem.end_time);

          const started = !startTime || startTime < now;
          const ended = endTime && endTime < now;
          const afterStartLimit = !select.start_time || new Date(select.start_time) < startTime;
          const beforeEndLimit = !select.end_time || new Date(select.end_time) > startTime;

          switch(select.schedule?.toLowerCase()) {
            case "vod" :
              if(mediaItem.live_video) { return false; }
              break;

            case "live":
              if(!started || ended || !mediaItem.live_video) { return false; }

              break;

            case "live_and_upcoming":
              if(ended || !beforeEndLimit || !mediaItem.live_video) { return false; }

              break;

            case "upcoming":
              if(started || !beforeEndLimit || !mediaItem.live_video) { return false; }

              break;

            case "past":
              if(!ended || !afterStartLimit) { return false; }

              break;

            case "period":
              if(!afterStartLimit || !beforeEndLimit) { return false; }

              break;
          }
        }
      }

      // Tags
      if(select.tags?.length > 0 && select.tags.find(tag => !mediaItem.tags.includes(tag))) {
        return false;
      }

      // Attributes
      for(const attributeId of (select.attributes || [])) {
        if(Array.isArray(select.attribute_values[attributeId])) {
          if(
            !(mediaItem?.attributes?.[attributeId] || [])
              .find(attribute => select.attribute_values[attributeId].includes(attribute))
          ) {
            return false;
          }
        } else if(!mediaItem?.attributes?.[attributeId]?.includes(select.attribute_values[attributeId])) {
          return false;
        }
      }

      return true;
    });

    if(!select.sort_order) { return filteredMedia; }

    return filteredMedia.sort((a, b) => {
      let titleComparison = (a.catalog_title || a.title) < (b.catalog_title || b.title) ? -1 : 1;
      let scheduleComparison = 0;
      let timeComparison = 0;

      // For live comparison, regardless of direction we want live content to show first, followed by vod content
      if(a.live_video) {
        if(b.live_video) {
          timeComparison =
            a.start_time === b.start_time ? titleComparison :
              a.start_time < b.start_time ? -1 : 1;
        } else {
          timeComparison = -1;
          scheduleComparison = -1;
        }
      } else if(b.live_video) {
        scheduleComparison = 1;
        timeComparison = 1;
      }

      switch(select.sort_order) {
        case "title_asc":
          return titleComparison;
        case "title_desc":
          return -1 * titleComparison;
        case "time_desc":
          return scheduleComparison || (-1 * timeComparison) || titleComparison;
        // "time_asc" is the default case
        default:
          return scheduleComparison || timeComparison || titleComparison;
      }
    });
  });

  PermissionItem({permissionItemId}) {
    const permissionItem = this.permissionItems[permissionItemId];

    if(!permissionItem) {
      this.Log(`Unable to find permission item ${permissionItemId}`, true);
    }

    return permissionItem;
  }

  ResolvePermission({
    mediaPropertySlugOrId,
    pageSlugOrId,
    sectionSlugOrId,
    sectionItemId,
    mediaCollectionSlugOrId,
    mediaListSlugOrId,
    mediaItemSlugOrId,
    search=false
  }) {
    // Resolve permissions from top down
    let authorized = true;
    let behavior = this.PERMISSION_BEHAVIORS.HIDE;
    let cause;
    let causeId;
    let permissionItemIds;
    let sectionItem;
    let isTestContent = false;

    const mediaProperty = this.MediaProperty({mediaPropertySlugOrId});
    behavior = mediaProperty?.metadata?.permissions?.behavior || behavior;

    let alternatePageId = (
      behavior === this.PERMISSION_BEHAVIORS.SHOW_ALTERNATE_PAGE &&
      mediaProperty?.metadata?.permissions?.alternate_page_id
    );

    let secondaryPurchaseOption = (
      behavior === this.PERMISSION_BEHAVIORS.SHOW_PURCHASE &&
      mediaProperty?.metadata?.permissions?.secondary_market_purchase_option
    );

    const page = this.MediaPropertyPage({mediaPropertySlugOrId, pageSlugOrId: pageSlugOrId || "main"});
    behavior = page?.permissions?.behavior || behavior;

    alternatePageId = (
      page?.permissions?.behavior === this.PERMISSION_BEHAVIORS.SHOW_ALTERNATE_PAGE &&
      page?.permissions?.alternate_page_id
    ) || alternatePageId;

    secondaryPurchaseOption = (
      page?.permissions?.behavior === this.PERMISSION_BEHAVIORS.SHOW_PURCHASE &&
      page?.permissions?.permissions?.secondary_market_purchase_option
    ) || secondaryPurchaseOption;

    if(sectionSlugOrId) {
      const section = this.MediaPropertySection({mediaPropertySlugOrId, sectionSlugOrId});

      if(section) {
        behavior = section.permissions?.behavior || behavior;

        if(!section.authorized) {
          authorized = false;
          permissionItemIds = section.permissions?.permission_item_ids || [];
          cause = "Section permissions";
          causeId = section.id;
        }

        alternatePageId =
          (
            section.permissions?.behavior === this.PERMISSION_BEHAVIORS.SHOW_ALTERNATE_PAGE &&
            section.permissions?.alternate_page_id
          ) || alternatePageId;

        secondaryPurchaseOption =
          (
            section.permissions?.behavior === this.PERMISSION_BEHAVIORS.SHOW_PURCHASE &&
            section.permissions?.secondary_market_purchase_option
          ) || secondaryPurchaseOption;

        if(sectionItemId) {
          sectionItem = section?.content
            ?.find(sectionItem => sectionItem.id === sectionItemId);

          if(sectionItem) {
            if(!sectionItem.authorized) {
              authorized = false;
              permissionItemIds = sectionItem.permissions?.permission_item_ids || [];
              cause = "Section item permissions";
              causeId = sectionItem.id;
            }

            behavior = sectionItem.permissions?.behavior || behavior;

            alternatePageId =
              (
                sectionItem.permissions?.behavior === this.PERMISSION_BEHAVIORS.SHOW_ALTERNATE_PAGE &&
                sectionItem.permissions?.alternate_page_id
              ) || alternatePageId;

            secondaryPurchaseOption =
              (
                sectionItem.permissions?.behavior === this.PERMISSION_BEHAVIORS.SHOW_PURCHASE &&
                sectionItem.permissions?.secondary_market_purchase_option
              ) || secondaryPurchaseOption;
          }

          // Section item 'disabled' option - apply regardless of authorization status but don't override 'hide'
          if(sectionItem && sectionItem.disabled && !(!authorized && behavior === this.PERMISSION_BEHAVIORS.HIDE)) {
            authorized = false;
            behavior = this.PERMISSION_BEHAVIORS.DISABLE;
            cause = "Section item disabled";
            causeId = sectionItem.id;
          }
        }
      }
    }

    if(search) {
      behavior = mediaProperty?.metadata.permissions.search_permissions_behavior || behavior;
      alternatePageId = mediaProperty?.metadata.permissions.search_permissions_alternate_page_id || alternatePageId;
      secondaryPurchaseOption = mediaProperty?.metadata.permissions.search_permissions_secondary_market_purchase_option || secondaryPurchaseOption;
    }

    if(authorized && mediaCollectionSlugOrId) {
      const mediaCollection = this.MediaPropertyMediaItem({mediaPropertySlugOrId, mediaItemSlugOrId: mediaCollectionSlugOrId});

      if(mediaCollection && !mediaCollection.authorized) {
        isTestContent = mediaCollection.test_content;
        authorized = false;
        permissionItemIds = mediaCollection.permissions?.map(permission => permission.permission_item_id) || [];
        cause = "Media collection permissions";
        causeId = mediaCollection.id;
      }
    }

    if(authorized && mediaListSlugOrId) {
      const mediaList = this.MediaPropertyMediaItem({mediaPropertySlugOrId, mediaItemSlugOrId: mediaListSlugOrId});

      if(mediaList && !mediaList.authorized) {
        isTestContent = mediaList.test_content;
        authorized = false;
        permissionItemIds = mediaList.permissions?.map(permission => permission.permission_item_id) || [];
        cause = "Media list permissions";
        causeId = mediaList.id;
      }
    }

    if(authorized && mediaItemSlugOrId) {
      const mediaItem = this.MediaPropertyMediaItem({mediaPropertySlugOrId, mediaItemSlugOrId});

      if(mediaItem && !mediaItem?.authorized) {
        isTestContent = mediaItem.test_content;
        authorized = false;
        permissionItemIds = mediaItem.permissions?.map(permission => permission.permission_item_id) || [];
        cause = "Media permissions";
        causeId = mediaItem.id;
      }
    }

    if(behavior === this.PERMISSION_BEHAVIORS.SHOW_IF_UNAUTHORIZED) {
      authorized = !authorized;
      behavior = this.PERMISSION_BEHAVIORS.HIDE;
    }

    permissionItemIds = (permissionItemIds || [])
      .filter(permissionItemId => !!this.permissionItems[permissionItemId])
      .sort((a, b) => {
        const i1 = this.permissionItems[a];
        const i2 = this.permissionItems[b];

        if(!i1.priority && typeof !i2.priority) {
          return 0;
        } else if(!i2.priority) {
          return -1;
        } else if(!i1.priority) {
          return 1;
        }

        return i1.priority < i2.priority ? -1 : 1;
      });

    const purchasable = (permissionItemIds.length > 0 && !!secondaryPurchaseOption) || !!permissionItemIds.find(permissionItemId =>
      this.permissionItems[permissionItemId]?.purchasable
    );

    const purchaseAuthorized = !!permissionItemIds.find(permissionItemId =>
      this.permissionItems[permissionItemId]?.purchaseAuthorized
    );

    const purchaseUnauthorizedBehavior = mediaProperty?.metadata.permissions?.permission_items_unauthorized_permissions_behavior || behavior;
    if(sectionItem?.type === "item_purchase") {
      if(
         PurchaseParamsToItems(
          {
            type: "purchase",
            sectionSlugOrId,
            sectionItemId
          },
          sectionItem?.resolvedPermissions?.secondaryPurchaseOption
        )
           ?.filter(item => item.purchasable).length === 0
      ) {
        authorized = false;
        cause = "No purchasable items";
      }
    } else if(!authorized && !purchaseAuthorized) {
      cause = `${cause} and not purchasable`;
      behavior = purchaseUnauthorizedBehavior;
      alternatePageId = (
        purchaseUnauthorizedBehavior === this.PERMISSION_BEHAVIORS.SHOW_ALTERNATE_PAGE &&
        mediaProperty?.metadata.permissions?.permission_items_unauthorized_alternate_page_id
      ) || alternatePageId;
    }

    const purchaseGate = !authorized && behavior === this.PERMISSION_BEHAVIORS.SHOW_PURCHASE;
    let showAlternatePage = !authorized && behavior === this.PERMISSION_BEHAVIORS.SHOW_ALTERNATE_PAGE;

    if(showAlternatePage) {
      const page = this.MediaPropertyPage({mediaPropertySlugOrId, pageSlugOrId: alternatePageId ? alternatePageId : undefined});

      alternatePageId = page?.slug || page?.id;

      if(!alternatePageId) {
        showAlternatePage = false;
        this.Log("Warning: Show alternate page permission set but alternate page not valid", true);
        this.Log(arguments, true);
        behavior = this.PERMISSION_BEHAVIORS.HIDE;
      }
    }

    if(isTestContent && !authorized) {
      behavior = this.PERMISSION_BEHAVIORS.HIDE;
    }

    let hide = !authorized && (!behavior || behavior === this.PERMISSION_BEHAVIORS.HIDE || (purchaseGate && permissionItemIds.length === 0));
    // Behavior is purchase, but no purchasable items and 'no purchase page' not enabled
    if(
      !authorized &&
      behavior === this.PERMISSION_BEHAVIORS.SHOW_PURCHASE &&
      !purchaseAuthorized &&
      !this.MediaProperty({mediaPropertySlugOrId})?.metadata?.no_purchase_available_page?.enabled
    ) {
      hide = true;
    }

    return {
      authorized,
      purchasable: !!purchasable && !!purchaseAuthorized,
      behavior,
      // Hide by default, or if behavior is hide, or if no purchasable permissions are available
      hide,
      disable: !authorized && behavior === this.PERMISSION_BEHAVIORS.DISABLE,
      purchaseGate,
      secondaryPurchaseOption,
      showAlternatePage,
      alternatePageId,
      permissionItemIds,
      cause: cause || "",
      causeId
    };
  }

  ActionVisible({permissions, behavior, visibility}) {
    if(behavior === "sign_in" && this.rootStore.loggedIn) {
      return false;
    }

    const hasPermissions = !!permissions?.find(permissionItemId =>
      this.permissionItems[permissionItemId]?.authorized
    );

    switch(visibility) {
      case "always":
        return true;
      case "authorized":
        return hasPermissions;
      case "authenticated":
        return this.rootStore.loggedIn;
      case "unauthorized":
        return this.rootStore.loggedIn && !hasPermissions;
      case "unauthenticated":
        return !this.rootStore.loggedIn;
      case "unauthenticated_or_unauthorized":
        return !this.rootStore.loggedIn || !hasPermissions;
    }
  }

  CardTheme({mediaPropertySlugOrId, pageSlugOrId, sectionSlugOrId, search=false, searchLevel="primary"}) {
    const property = this.MediaProperty({
      mediaPropertySlugOrId: mediaPropertySlugOrId || this.rootStore.currentPropertyId
    })?.metadata;

    let cardThemeId, hoverCardDisplay, hoverCardAspectRatio;
    if(search) {
      cardThemeId = property?.search?.[`${searchLevel}_filter_card_theme_id`];
    } else {
      cardThemeId =
        // Section
        this.MediaPropertySection({mediaPropertySlugOrId, sectionSlugOrId})?.display?.card_theme_id ||
        // Page
        this.MediaPropertyPage({mediaPropertySlugOrId, pageSlugOrId})?.card_theme_id ||
        // Property
        property?.card_theme_id;

      hoverCardDisplay =
        // Section
        this.MediaPropertySection({mediaPropertySlugOrId, sectionSlugOrId})?.display?.hover_card_display ||
        // Page
        this.MediaPropertyPage({mediaPropertySlugOrId, pageSlugOrId})?.hover_card_display ||
        // Property
        property?.hover_card_display || "none";

      hoverCardAspectRatio = this.MediaPropertySection({mediaPropertySlugOrId, sectionSlugOrId})?.display?.hover_card_aspect_ratio;
    }

    if(!this.cardThemes[cardThemeId] || this.cardThemes[cardThemeId].mobile !== this.rootStore.mobile) {
      let cardTheme = property?.styling?.card_themes?.[cardThemeId];

      if(!cardTheme) {
        cardTheme = DefaultCardTheme;
      }

      this.cardThemes[cardThemeId] = CardThemeProperties({theme: cardTheme, noMobile: !!search});
      this.cardThemes[cardThemeId].mobile = this.rootStore.mobile;
    }

    return {
      cardTheme: this.cardThemes[cardThemeId],
      hoverCardDisplay: {
        display: hoverCardDisplay,
        aspectRatio: hoverCardAspectRatio,
        showDetailsModal: property?.show_details_modal
      }
    };
  }

  LoadMediaPropertyHashes = flow(function * () {
    return yield this.LoadResource({
      key: "MediaPropertySlugs",
      id: "media-property-slugs",
      anonymous: true,
      ttlSeconds: 30,
      Load: async () => {
        let metadata;
        if(this.client) {
          metadata = await this.client.ContentObjectMetadata({
            libraryId: this.rootStore.siteConfiguration.siteLibraryId,
            objectId: this.rootStore.siteConfiguration.siteId,
            metadataSubtree: "public/asset_metadata/media_properties"
          });
        } else {
          // Load from global url if client is not yet initialized
          const metadataUrl = new URL(
            this.rootStore.network === "demo" ?
              "https://demov3.net955210.contentfabric.io/s/demov3" :
              "https://main.glb.contentfabric.io/s/main"
          );

          metadataUrl.pathname = UrlJoin(
            metadataUrl.pathname,
            "qlibs",
            this.rootStore.siteConfiguration.siteLibraryId,
            "q",
            this.rootStore.siteConfiguration.siteId,
            "meta/public/asset_metadata/media_properties"
          );

          metadataUrl.searchParams.set("resolve", "false");

          metadata = (await (await fetch(metadataUrl.toString())).json()) || {};
        }

        let mediaPropertyHashes = {};
        let mediaPropertyIds = {};
        let mediaPropertySlugs = {};
        Object.keys(metadata).forEach(mediaPropertySlug => {
          let mediaPropertyHash = metadata[mediaPropertySlug]?.latestHash || metadata[mediaPropertySlug]?.["/"]?.split("/")?.find(segment => segment.startsWith("hq__"));

          if(mediaPropertyHash) {
            const mediaPropertyId = Utils.DecodeVersionHash(mediaPropertyHash).objectId;

            mediaPropertyHashes[mediaPropertySlug] = mediaPropertyHash;
            mediaPropertyHashes[mediaPropertyId] = mediaPropertyHash;

            mediaPropertyIds[mediaPropertySlug] = mediaPropertyId;
            mediaPropertyIds[mediaPropertyId] = mediaPropertyId;

            mediaPropertySlugs[mediaPropertySlug] = mediaPropertySlug;
            mediaPropertySlugs[mediaPropertyId] = mediaPropertySlug;
          }
        });

        // If preview is specified, make sure to load hashes for the current properties, even if not linked
        if(this.previewAll) {
          const {mediaPropertySlugOrId, parentMediaPropertySlugOrId} = this.rootStore.routeParams;

          await Promise.all(
            [mediaPropertySlugOrId, parentMediaPropertySlugOrId].map(async mediaPropertySlugOrId => {
              if(!mediaPropertySlugOrId) { return; }
              const id = mediaPropertyIds[mediaPropertySlugOrId];
              let slug = mediaPropertySlugs[mediaPropertySlugOrId];
              const latestHash = await this.rootStore.client.LatestVersionHash({objectId: id});
              const latestSlug = await this.rootStore.client.ContentObjectMetadata({versionHash: latestHash, metadataSubtree: "/public/asset_metadata/info/slug"});

              mediaPropertyHashes[id] = latestHash;
              mediaPropertyHashes[slug] = latestHash;
              mediaPropertyHashes[latestSlug] = latestHash;

              mediaPropertyIds[id] = id;
              mediaPropertyIds[slug] = id;
              mediaPropertyIds[latestSlug] = id;

              mediaPropertySlugs[id] = latestSlug;
              mediaPropertySlugs[slug] = latestSlug;
              mediaPropertySlugs[latestSlug] = latestSlug;


              metadata[slug] = { latestHash };
            })
          );
        }

        this.mediaPropertyHashes = mediaPropertyHashes;
        this.mediaPropertyIds = mediaPropertyIds;
        this.mediaPropertySlugs = mediaPropertySlugs;
      }
    });
  });

  LoadMediaProperties = flow(function * () {
    return yield this.LoadResource({
      key: "MediaProperties",
      id: "media-properties",
      anonymous: true,
      Load: async () => {
        const metadataUrl = new URL(
          this.rootStore.network === "demo" ?
            "https://demov3.net955210.contentfabric.io/s/demov3" :
            "https://main.glb.contentfabric.io/s/main"
        );

        metadataUrl.pathname = UrlJoin(
          metadataUrl.pathname,
          "qlibs",
          this.rootStore.siteConfiguration.siteLibraryId,
          "q",
          this.rootStore.siteConfiguration.siteId,
          "meta/public/asset_metadata"
        );
        metadataUrl.searchParams.set("resolve", "true");
        metadataUrl.searchParams.set("resolve_ignore_errors", "true");
        metadataUrl.searchParams.set("resolve_include_source", "true");
        metadataUrl.searchParams.set("link_depth", "2");

        [
          "info/main_page_property_lists",
          "tenants/*/.",
          "tenants/*/media_properties/*/.",
          "tenants/*/media_properties/*/name",
          "tenants/*/media_properties/*/title",
          "tenants/*/media_properties/*/slug",
          "tenants/*/media_properties/*/image",
          "tenants/*/media_properties/*/image_hash",
          "tenants/*/media_properties/*/featured_image",
          "tenants/*/media_properties/*/featured_image_hash",
          "tenants/*/media_properties/*/main_page_title",
          "tenants/*/media_properties/*/main_page_description",
          "tenants/*/media_properties/*/main_page_logo",
          "tenants/*/media_properties/*/main_page_logo_hash",
          "tenants/*/media_properties/*/main_page_logo_scale",
          "tenants/*/media_properties/*/main_page_card_video",
          "tenants/*/media_properties/*/main_page_card_video_info",
          "tenants/*/media_properties/*/main_page_inaccessible",
          "tenants/*/media_properties/*/main_page_inaccessible_message",
          "tenants/*/media_properties/*/show_on_main_page",
          "tenants/*/media_properties/*/main_page_url",
          "tenants/*/media_properties/*/parent_property"
        ].forEach(select => metadataUrl.searchParams.append("select", select));

        const metadata = await (await fetch(metadataUrl.toString())).json();

        let allProperties = {};
        const properties = Object.keys(metadata?.tenants || {}).map(tenantSlug => {
          return Object.keys(metadata.tenants[tenantSlug]?.media_properties || {}).map(propertySlug => {
            try {
              let property = metadata.tenants[tenantSlug].media_properties[propertySlug];

              const propertyId = Utils.DecodeVersionHash(property["."].source).objectId;
              property = {
                ...property,
                tenantSlug,
                tenantObjectHash: metadata.tenants[tenantSlug]["."].source,
                tenantObjectId: Utils.DecodeVersionHash(metadata.tenants[tenantSlug]["."].source).objectId,
                propertyHash: property["."].source,
                propertyId
              };

              // Generate image urls
              if(property.image) {
                property.image.url = StaticFabricUrl({versionHash: property.propertyHash, link: property.image});
              }

              if(property.featured_image) {
                property.featured_image.url = StaticFabricUrl({versionHash: property.propertyHash, link: property.featured_image});
              }

              if(property.main_page_logo) {
                property.main_page_logo.url = StaticFabricUrl({versionHash: property.propertyHash, link: property.main_page_logo});
              }

              allProperties[property.propertyId] = property;
              allProperties[property.slug] = property;

              return property;
            } catch(error) {
              this.Log(`Failed to load property ${tenantSlug}/${propertySlug}`, true);
              this.Log(error, true);
            }
          })
            .filter(property => property);
        })
          .flat()
          .filter(property => property.show_on_main_page)
          .sort((a, b) => a.order < b.order ? -1 : 1);

        this.allMediaProperties = allProperties;

        return {
          properties,
          propertyLists: metadata.info.main_page_property_lists || []
        };
      }
    });
  });

  LoadMediaPropertyCustomizationMetadata = flow(function * ({mediaPropertySlugOrId, force=false}) {
    if(mediaPropertySlugOrId === "oidc") { return {}; }

    if(!this.mediaPropertyHashes[mediaPropertySlugOrId]) {
      yield this.LoadMediaPropertyHashes();
    }

    return yield this.LoadResource({
      key: "MediaPropertyCustomizationMetadata",
      id: this.mediaPropertyIds[mediaPropertySlugOrId] || mediaPropertySlugOrId,
      force,
      anonymous: true,
      Load: async () => {
        const mediaProperty = this.MediaProperty({mediaPropertySlugOrId});
        if(mediaProperty) {
          return mediaProperty?.metadata;
        }

        const isPreview = this.previewAll || mediaPropertySlugOrId === this.previewPropertyId;

        let versionHash = this.mediaPropertyHashes[mediaPropertySlugOrId];
        if(isPreview) {
          versionHash = await this.client.LatestVersionHash({
            versionHash,
            objectId: !versionHash && mediaPropertySlugOrId
          });
        }

        if(!versionHash && !mediaPropertySlugOrId?.startsWith("iq__")) {
          throw Error("Unable to find property " + mediaPropertySlugOrId);
        }

        const storageKey = `customization-metadata-${versionHash}`;

        const localizationKey = await this.GetLocalizationKey({
          mediaPropertyId: this.client.utils.DecodeVersionHash(versionHash).objectId
        });

        const metadata =
          (!this.previewAll && this.rootStore.GetSessionStorageJSON(storageKey, true)) ||
          await this.client.ContentObjectMetadata({
            versionHash,
            metadataSubtree: "/public/asset_metadata/info",
            produceLinkUrls: true,
            localizationSubtree: !localizationKey ? undefined :
              `/public/asset_metadata/localizations/${localizationKey}/info`,
            select: [
              "language",
              "localizations",
              "tenant",
              "login",
              "styling",
              "domain"
            ]
          });

        metadata.language = metadata.language || "en";
        metadata.localizations = metadata.localizations || [];

        this.rootStore.SetSessionStorage(
          storageKey,
          this.client.utils.B64(JSON.stringify(metadata))
        );

        metadata.mediaPropertyId = this.mediaPropertyIds[mediaPropertySlugOrId] || mediaPropertySlugOrId;

        return metadata;
      }
    });
  });

  MediaPropertyShouldReload = flow(function * ({mediaPropertySlugOrId}) {
    const existingProperty = yield this.MediaProperty({mediaPropertySlugOrId});

    if(!existingProperty) {
      return;
    }

    let latestPropertyHash;
    if(this.previewAll || this.previewPropertyId === existingProperty.mediaPropertyId) {
      // Preview - load latest
      latestPropertyHash = yield this.client.LatestVersionHash({objectId: existingProperty.mediaPropertyId});
    } else {
      // Load from tree
      yield this.LoadMediaPropertyHashes();
      latestPropertyHash = this.mediaPropertyHashes[mediaPropertySlugOrId];
    }

    // Check if property has updated
    if(existingProperty.mediaPropertyHash !== latestPropertyHash) {
      this.Log(`Reloading property ${mediaPropertySlugOrId} - Version updated`, "warn");
      return true;
    }

    if(!this.rootStore.CurrentAddress()) { return; }

    // Check if user has acquired new item(s)
    if((Date.now() - existingProperty.__permissionsLastChecked || 0) < 30000) {
      return;
    }

    const ownedItemCount = (yield this.rootStore.walletClient.UserItems())?.paging?.total;
    const shouldReload = ownedItemCount !== existingProperty.__ownedItemCount;

    runInAction(() => {
      existingProperty.__permissionsLastChecked = Date.now();
      existingProperty.__ownedItemCount = ownedItemCount;
    });

    return shouldReload;
  });

  LoadOwnedItems = flow(function * ({marketplaceId, force=false}={}) {
    return yield this.LoadResource({
      key: "OwnedItems",
      id: `owned-items-${marketplaceId}`,
      ttlSeconds: 60,
      force,
      Load: async () => {
        if(!this.rootStore.loggedIn) {
          this._ownedItems[marketplaceId] = [];
          return;
        }

        this._ownedItems[marketplaceId] = (await this.rootStore.walletClient.UserItems({
          userAddress: this.rootStore.CurrentAddress(),
          marketplaceId,
          limit: 1000
        })).results || [];

        return this._ownedItems[marketplaceId];
      }
    });
  });

  GetLocalizationKey = flow(function * ({mediaPropertyId}) {
    return yield this.LoadResource({
      key: "LocalizationKey",
      id: `localization-key-${mediaPropertyId}`,
      ttlSeconds: 60,
      anonymous: true,
      Load: async () => {
        // Localization
        const isPreview = this.previewAll || mediaPropertyId === this.previewPropertyId;
        let versionHash = this.mediaPropertyHashes[mediaPropertyId];
        if(isPreview) {
          versionHash = await this.client.LatestVersionHash({
            versionHash,
            objectId: mediaPropertyId
          });
        }

        const localizationInfo = (await this.client.ContentObjectMetadata({
          versionHash,
          metadataSubtree: "/public/asset_metadata/info",
          produceLinkUrls: true,
          select: [
            "language",
            "localizations",
          ]
        })) || {};

        // User's languages, in priority order
        const userLanguages = [
          localStorage.getItem(`lang-${mediaPropertyId}`),
          ...navigator.languages
        ]
          .filter(l => l);

        // Available property languages
        const availableLocalizations = [
          localizationInfo.language || "en",
          ...(localizationInfo.localizations || [])
        ];

        let localizationKey;
        userLanguages.forEach(userKey => {
          if(localizationKey) {
            return;
          }

          // Prefer exact match
          localizationKey = availableLocalizations.find(key => userKey.toLowerCase() === key.toLowerCase());
        });

        if(!localizationKey) {
          userLanguages.forEach(userKey => {
            if(localizationKey) {
              return;
            }

            // Look for close matches, eg. pt-br =~ pt or pt-pt
            localizationKey = availableLocalizations.find(key =>
              userKey.split("-")[0].toLowerCase() === key.split("-")[0].toLowerCase()
            );
          });
        }

        if(localizationKey === localizationInfo.language) {
          localizationKey = undefined;
        }

        return localizationKey;
      }
    });
  });

  LoadMediaProperty = flow(function * ({mediaPropertySlugOrId, force=false}) {
    this.loadingProgress = 0;
    yield this.LoadMediaPropertyHashes();

    // Check if we should automatically reload - if the user has acquired new item(s) since last load
    force = force || (yield this.MediaPropertyShouldReload({mediaPropertySlugOrId}));

    yield this.LoadResource({
      key: "MediaProperty",
      id: this.mediaPropertyIds[mediaPropertySlugOrId] || mediaPropertySlugOrId,
      force,
      Load: async () => {
        const isPreview = this.previewAll || mediaPropertySlugOrId === this.previewPropertyId;

        let versionHash = this.mediaPropertyHashes[mediaPropertySlugOrId];
        if(isPreview) {
          versionHash = await this.client.LatestVersionHash({
            versionHash,
            objectId: !versionHash && mediaPropertySlugOrId
          });
        }

        if(!versionHash && !mediaPropertySlugOrId?.startsWith("iq__")) {
          throw Error("Unable to find property " + mediaPropertySlugOrId);
        }

        const mediaPropertyId = versionHash && Utils.DecodeVersionHash(versionHash).objectId;

        const localizationKey = await this.GetLocalizationKey({mediaPropertyId});

        this.SetPropertyLanguage({mediaPropertyId, localizationKey, reload: false});

        this.rootStore.SetLanguage(localizationKey);
        this.rootStore.walletClient.localization = localizationKey;

        const metadata = await this.client.ContentObjectMetadata({
          versionHash,
          metadataSubtree: "/public/asset_metadata/info",
          produceLinkUrls: true,
          resolveLinks: !isPreview,
          resolveIgnoreErrors: true,
          resolveIncludeSource: true,
          linkDepthLimit: 1,
          queryParams: !this.rootStore.loggedIn ? undefined :
            { userAddress: this.rootStore.CurrentAddress() },
          localizationSubtree: !localizationKey ? undefined :
            `/public/asset_metadata/localizations/${localizationKey}/info`
        });

        this.loadingProgress = 30;

        if(sessionStorage.getItem("openid")) {
          metadata.login.settings = {
            ...metadata.login.settings,
            use_openid: true,
            openid_endpoint: "https://login.sit-identity-cdn.ca-digi.com/oidc/op/v1.0/3_KpMYzpHCEDK5pfaGckE4CitUMVlVYUA8kGeBetcNHmo9TUBj3ajj-Z1DFsaJ_Y8I/.well-known/openid-configuration",
            openid_client_id: "XIgKfNmVnJyemX-6RaDcllui",
            openid_logout_url: "https://sit-identity-cdn.ca-digi.com/logout"
          };
        }

        metadata.mediaPropertyId = mediaPropertyId;

        // Start loading associated marketplaces and owned items in those marketplaces but don't block on it
        (metadata.associated_marketplaces || []).map(({marketplace_id}) => {
          this.rootStore.LoadMarketplace({marketplaceId: marketplace_id, localizationKey, force: true});
          this.LoadOwnedItems({marketplaceId: marketplace_id, localizationKey, force});
        });

        this.loadingProgress = 60;

        if(!isPreview && metadata.permission_set_links) {
          // Load from links
          await Promise.all(
            Object.keys(metadata.permission_set_links).map(async permissionSetId => {
              try {
                await this.LoadPermissionSet({
                  permissionSetId,
                  metadata: metadata.permission_set_links[permissionSetId],
                  localizationKey,
                  force
                });
              } catch(error) {
                this.Log("Unable to load permission set", permissionSetId, true);
                this.Log(error, true);
              }
            })
          );
        } else {
          // Load latest versions
          await Promise.all(
            (metadata.permission_sets || []).map(async permissionSetId => {
              try {
                await this.LoadPermissionSet({permissionSetId, localizationKey, force});
              } catch(error) {
                this.Log("Unable to load permission set", permissionSetId, true);
                this.Log(error, true);
              }
            })
          );
        }

        this.loadingProgress = 80;

        // Load Media Catalogs
        let mediaCatalogContent;
        if(!isPreview && metadata.media_catalog_links) {
          // Load from links
          mediaCatalogContent = await Promise.all(
            Object.keys(metadata.media_catalog_links).map(async mediaCatalogId => {
              try {
                return await this.LoadMediaCatalog({
                  mediaCatalogId,
                  metadata: metadata.media_catalog_links[mediaCatalogId],
                  localizationKey,
                  force
                });
              } catch(error) {
                this.Log("Unable to load media catalog", mediaCatalogId, true);
                this.Log(error, true);
                return { media: {}, tags: [] };
              }
            })
          );
        } else {
          // Load latest versions
          mediaCatalogContent = await Promise.all(
            (metadata.media_catalogs || []).map(async mediaCatalogId => {
              try {
                return await this.LoadMediaCatalog({mediaCatalogId, localizationKey, force});
              } catch(error) {
                this.Log("Unable to load media catalog", mediaCatalogId, true);
                this.Log(error, true);
                return { media: {}, tags: [] };
              }
            })
          );
        }

        this.loadingProgress = 98;

        this.tags = [...new Set([
          ...(this.tags || []),
          ...(mediaCatalogContent
            .map(({tags}) => tags)
            .flat())
        ])];

        let allMedia = {};
        mediaCatalogContent.forEach(({media}) =>
          allMedia = Object.assign(allMedia, media)
        );

        this.media = {
          ...(this.media || {}),
          ...allMedia
        };

        // Create a mapping from object ID -> media items
        let objectIdToMediaIdsMap = {};
        Object.values(this.media).forEach(media => {
          if(media.media_type !== "Video" || !media.media_link?.["/"]) {
            return;
          }

          const versionHash = LinkTargetHash(media.media_link);

          if(!versionHash) { return; }

          const objectId = this.client.utils.DecodeVersionHash(versionHash).objectId;

          if(!objectId) { return; }

          objectIdToMediaIdsMap[objectId] = [ ...(objectIdToMediaIdsMap[objectId] || []), media.id];
        });

        this.objectIdToMediaIdsMap = objectIdToMediaIdsMap;

        const indexableMedia = Object.values(this.media)
          .filter(mediaItem => mediaItem.authorized || mediaItem.permissions?.length > 0)
          .filter(mediaItem => metadata.media_catalogs.includes(mediaItem.media_catalog_id))
          .map(mediaItem => ({
            id: mediaItem.id,
            title: mediaItem.title || "",
            catalog_title: mediaItem.catalog_title || "",
            category: mediaItem.type
          }));

        const searchIndex = new MiniSearch({
          fields: ["title", "catalog_title"],
          storeFields: ["id", "title", "catalog_title", "category"]
        });
        searchIndex.addAll(indexableMedia);

        this.mediaSearchIndexes[mediaPropertyId] = searchIndex;

        // Resolve authorized state of sections and section items

        const ResolveSectionPermission = (sectionItem) => {
          let sectionAuthorized = true;
          if(sectionItem.permissions?.permission_item_ids?.length > 0) {
            sectionAuthorized = !!sectionItem.permissions.permission_item_ids.find(permissionItemId =>
              this.PermissionItem({permissionItemId})?.authorized
            );
          }

          return sectionAuthorized;
        };

        const sections = metadata.sections || {};
        Object.keys(sections).forEach(sectionId => {
          const section = metadata.sections[sectionId];
          metadata.sections[sectionId].authorized = ResolveSectionPermission(section);

          if(metadata.sections[sectionId].type === "manual") {
            section.content?.forEach((sectionItem, index) => {
              metadata.sections[sectionId].content[index].authorized = ResolveSectionPermission(sectionItem);
            });
          } else if(metadata.sections[sectionId].type === "hero") {
            section.hero_items?.forEach((sectionItem, index) => {
              metadata.sections[sectionId].hero_items[index].authorized = ResolveSectionPermission(sectionItem);
            });
          }
        });

        let permissions = {authorized: true};
        if(metadata.permissions?.property_permissions?.length > 0) {
          const authorized = metadata.permissions.property_permissions.find(permissionItemId =>
            this.PermissionItem({permissionItemId})?.authorized
          );

          if(!authorized) {
            permissions = {
              authorized: false,
              behavior: metadata.permissions.property_permissions_behavior,
              showAlternatePage: metadata.permissions.property_permissions_behavior === this.PERMISSION_BEHAVIORS.SHOW_ALTERNATE_PAGE,
              alternatePageId: metadata.permissions.property_permissions_alternate_page_id,
              purchaseGate: metadata.permissions.property_permissions_behavior === this.PERMISSION_BEHAVIORS.SHOW_PURCHASE,
              secondaryPurchaseOption: metadata.permissions.property_permissions_secondary_market_purchase_option,
              permissionItemIds: metadata.permissions.property_permissions,
              cause: "Property permissions"
            };
          }
        }

        let ownedItemCount = 0;
        if(this.rootStore.CurrentAddress()) {
          ownedItemCount = (await this.rootStore.walletClient.UserItems())?.paging?.total;
        }

        this.mediaProperties[mediaPropertyId] = {
          accountAddress: this.rootStore.CurrentAddress(),
          mediaPropertyHash: versionHash,
          mediaPropertyId: mediaPropertyId,
          mediaPropertySlug: metadata.slug,
          permissions,
          metadata,
          __permissionsLastChecked: Date.now(),
          __ownedItemCount: ownedItemCount
        };

        this.LoadMediaProgress({mediaPropertySlugOrId: mediaPropertyId});
        this.LoadAnalytics({mediaPropertySlugOrId: mediaPropertyId});
        this.LoadSearchQueries({mediaPropertySlugOrId: mediaPropertyId});
      }
    });

    this.loadingProgress = 100;

    return force;
  });

  LoadMediaCatalog = flow(function * ({mediaCatalogId, mediaCatalogHash, metadata, localizationKey, force}) {
    if(mediaCatalogHash) {
      mediaCatalogId = this.client.utils.DecodeVersionHash(mediaCatalogHash).objectId;
    } else {
      mediaCatalogHash = yield this.client.LatestVersionHash({objectId: mediaCatalogId});
    }

    return yield this.LoadResource({
      key: "MediaCatalog",
      id: `${mediaCatalogHash}-${localizationKey}`,
      force,
      Load: async () => {
        if(!metadata) {
          metadata = await this.client.ContentObjectMetadata({
            versionHash: mediaCatalogHash,
            metadataSubtree: "/public/asset_metadata/info",
            select: [
              "name",
              "permission_sets",
              "media",
              "media_collections",
              "media_lists",
              "attributes",
              "tags"
            ],
            produceLinkUrls: true,
            queryParams: !this.rootStore.loggedIn ? undefined :
              { userAddress: this.rootStore.CurrentAddress() },
            localizationSubtree: !localizationKey ? null :
              `/public/asset_metadata/localizations/${localizationKey}/info`
          });
        }

        await Promise.all(
          (metadata.permission_sets || []).map(async permissionSetId =>
            await this.LoadPermissionSet({permissionSetId, localizationKey})
          )
        );

        const IsAuthorized = mediaItem =>
          mediaItem.public ||
          !!mediaItem.permissions?.find(({permission_item_id}) => this.PermissionItem({permissionItemId: permission_item_id})?.authorized);

        const CanPurchaseAccess = mediaItem =>
          !!mediaItem.permissions?.find(({permission_item_id}) => this.PermissionItem({permissionItemId: permission_item_id})?.purchasable);

        runInAction(() => {
          this.mediaCatalogs[mediaCatalogId] = {
            name: metadata.name,
            versionHash: mediaCatalogHash,
            tags: metadata.tags || [],
            attributes: metadata.attributes || []
          };
        });

        const media = {
          ...(metadata.media || {}),
          ...(metadata.media_lists || {}),
          ...(metadata.media_collections || {}),
        };

        Object.keys(media).forEach(mediaId => {
          media[mediaId].media_catalog_id = mediaCatalogId;
          media[mediaId].authorized = IsAuthorized(media[mediaId]);
          media[mediaId].canPurchaseAccess = CanPurchaseAccess(media[mediaId]);

          if(media[mediaId].date) {
            media[mediaId].canonical_date = media[mediaId].date.split("T")[0];
          }
        });

        return {
          media,
          tags: metadata.tags || []
        };
      }
    });
  });

  LoadPermissionSet = flow(function * ({permissionSetId, permissionSetHash, metadata, localizationKey, force}) {
    if(permissionSetHash) {
      permissionSetId = this.client.utils.DecodeVersionHash(permissionSetHash).objectId;
    } else {
      permissionSetHash = yield this.client.LatestVersionHash({objectId: permissionSetId});
    }

    yield this.LoadResource({
      key: "PermissionSet",
      force,
      id: `${permissionSetId}-${localizationKey}`,
      Load: async () => {
        let permissionItems = metadata?.permissionItems;
        if(!permissionItems) {
          permissionItems = (await this.client.ContentObjectMetadata({
            versionHash: permissionSetHash,
            metadataSubtree: "/public/asset_metadata/info/permission_items",
            produceLinkUrls: true,
            queryParams: !this.rootStore.loggedIn ? undefined :
              { userAddress: this.rootStore.CurrentAddress() },
            localizationSubtree: !localizationKey ? null :
              `/public/asset_metadata/localizations/${localizationKey}/info/permission_items`
          })) || {};
        }

        let permissionContracts = {};
        await Promise.all(
          Object.keys(permissionItems).map(async permissionItemId => {
            const permissionItem = permissionItems[permissionItemId];
            if(!permissionItem?.marketplace?.marketplace_id) {
              return;
            }

            await this.rootStore.LoadMarketplace({marketplaceId: permissionItem.marketplace.marketplace_id, localizationKey});

            const marketplaceItem = this.rootStore.marketplaces[permissionItem.marketplace.marketplace_id]?.items
              ?.find(item => item.sku === permissionItem.marketplace_sku);

            let contractAddress = marketplaceItem?.nftTemplateMetadata?.address;

            if(!contractAddress) {
              this.Log(`Warning: No contract or missing item for permission item ${permissionItemId}. Marketplace ${permissionItem.marketplace.marketplace_id} SKU ${permissionItem.marketplace_sku}`);
              return;
            }

            contractAddress = this.client.utils.FormatAddress(contractAddress);

            if(!permissionContracts[permissionItem.marketplace.marketplace_id]) {
              permissionContracts[permissionItem.marketplace.marketplace_id] = {};
            }

            if(!permissionContracts[permissionItem.marketplace.marketplace_id][contractAddress]) {
              permissionContracts[permissionItem.marketplace.marketplace_id][contractAddress] = [];
            }

            permissionContracts[permissionItem.marketplace.marketplace_id][contractAddress].push(permissionItemId);

            if(permissionContracts?.[permissionItem.marketplace.marketplace_id]?.[contractAddress]?.length > 1) {
              this.Log("Warning: Multiple permission items have the same contract", "warn");
              this.Log(permissionContracts[permissionItem.marketplace.marketplace_id][contractAddress], "warn");
            }

            const itemInfo = NFTInfo({
              item: marketplaceItem
            });

            permissionItems[permissionItemId].purchasable = itemInfo?.marketplacePurchaseAvailable;
            permissionItems[permissionItemId].purchaseAuthorized = itemInfo?.marketplacePurchaseAuthorized;
            permissionItems[permissionItemId].marketplaceItem = marketplaceItem;
            permissionItems[permissionItemId].contractAddress = contractAddress;
          })
        );

        if(this.rootStore.loggedIn) {
          // Mark ownership
          await Promise.all(
            Object.keys(permissionContracts).map(async marketplaceId => {
              const ownedItems = await this.LoadOwnedItems({marketplaceId});

              for(const item of ownedItems) {
                const permissionItemIds = (permissionContracts[marketplaceId][this.client.utils.FormatAddress(item.contractAddress)]) || [];

                permissionItemIds.forEach(permissionItemId => {
                  permissionItems[permissionItemId].authorized = true;
                  permissionItems[permissionItemId].ownedItem = item;
                });
              }
            })
          );

          // Set alternate display on permission items
          Object.keys(permissionItems).forEach(permissionItemId => {
            if((permissionItems[permissionItemId]?.alternate_displays || []).length === 0) {
              return;
            }

            let alternateDisplay = permissionItems[permissionItemId]?.alternate_displays.find(display =>
              permissionItems[display.permission_item_id]?.authorized
            );

            if(alternateDisplay) {
              Object.keys(alternateDisplay).forEach(key =>
                key === "permission_item_id" ? undefined :
                  permissionItems[permissionItemId][key] = alternateDisplay[key]
              );
            }
          });
        }

        runInAction(() => {
          this.permissionItems = {
            ...this.permissionItems,
            ...permissionItems
          };
        });
      }
    });
  });

  LoadAnalytics = flow(function * ({mediaPropertySlugOrId}) {
    const mediaProperty = yield this.MediaProperty({mediaPropertySlugOrId});

    if(!mediaProperty) { return; }

    yield this.LoadResource({
      key: "Analytics",
      id: mediaProperty.mediaPropertyId,
      Load: async () => {
        let analyticsIds = (mediaProperty.metadata.analytics_ids || []);

        /* Default analytics
          if(analyticsIds.length === 0) {
            analyticsIds = [
              {type: "google_analytics_id", id: "G-JV6YRZHYG5"}
            ];
          }
        */

        for(const entry of analyticsIds) {
          try {
            switch(entry.type) {
              case "google_analytics_id":
                this.Log("Initializing Google Analytics", "warn");

                const s = document.createElement("script");
                s.setAttribute("src", `https://www.googletagmanager.com/gtag/js?id=${entry.id}`);
                s.async = true;
                document.head.appendChild(s);

                window.dataLayer = window.dataLayer || [];

                function gtag() {
                  window.dataLayer.push(arguments);
                }

                window.gtag = gtag;

                let additionalParams = {};
                if(this.rootStore.CurrentAddress()) {
                  additionalParams.user_id = this.rootStore.CurrentAddress();
                }

                gtag("js", new Date());
                gtag("config", entry.id, { send_page_view: false, ...additionalParams });

                window.__gtagpv = () => window.gtag("config", entry.id, {page_path: window.location.pathname, ...additionalParams});

                window.ac = {g: gtag};

                break;

              case "google_tag_manager_id":
                this.Log("Initializing Google Tag Manager Analytics", "warn");

                (function(w, d, s, l, i) {
                  w[l] = w[l] || [];
                  w[l].push({
                    "gtm.start":
                      new Date().getTime(), event: "gtm.js"
                  });
                  var f = d.getElementsByTagName(s)[0],
                    j = d.createElement(s), dl = l != "dataLayer" ? "&l=" + l : "";
                  j.async = true;
                  j.src =
                    "https://www.googletagmanager.com/gtm.js?id=" + i + dl;
                  f.parentNode.insertBefore(j, f);
                })(window, document, "script", "dataLayer", entry.id);

                break;

              case "meta_pixel_id":
                this.Log("Initializing Meta Analytics", "warn");

                !function(f, b, e, v, n, t, s) {
                  if(f.fbq) return;
                  n = f.fbq = function() {
                    n.callMethod ?
                      n.callMethod.apply(n, arguments) : n.queue.push(arguments);
                  };
                  if(!f._fbq) f._fbq = n;
                  n.push = n;
                  n.loaded = !0;
                  n.version = "2.0";
                  n.queue = [];
                  t = b.createElement(e);
                  t.async = !0;
                  t.src = v;
                  s = b.getElementsByTagName(e)[0];
                  s.parentNode.insertBefore(t, s);
                }(window, document, "script",
                  "https://connect.facebook.net/en_US/fbevents.js");
                fbq("init", entry.id);

                break;

              case "app_nexus_segment_id":
                this.Log("Initializing App Nexus Analytics", "warn");

                const pixel = document.createElement("img");

                pixel.setAttribute("width", "1");
                pixel.setAttribute("height", "1");
                pixel.style.display = "none";
                pixel.setAttribute("src", `https://secure.adnxs.com/seg?add=${entry.id}&t=2`);

                document.body.appendChild(pixel);

                break;

              case "twitter_pixel_id":
                this.Log("Initializing Twitter Analytics", "warn");

                !function(e, t, n, s, u, a) {
                  e.twq || (s = e.twq = function() {
                    s.exe ? s.exe.apply(s, arguments) : s.queue.push(arguments);
                  }, s.version = "1.1", s.queue = [], u = t.createElement(n), u.async = !0, u.src = "https://static.ads-twitter.com/uwt.js",
                  a = t.getElementsByTagName(n)[0], a.parentNode.insertBefore(u, a));
                }(window, document, "script");
                twq("config", entry.id);

                break;

              default:
                break;
            }
          } catch(error) {
            this.Log(`Failed to initialize analytics for ${entry.type}`, true);
            this.Log(error, true);
          }
        }
      }
    });
  });

  AnalyticsPageView() {
    try {
      this.Log(`Logging page view for ${window.location.pathname}`, "warn");
      window.__gtagpv?.();
      window.fbq?.("track", "PageView");
    } catch(error) {
      this.Log("Failed to send analytics page view", true);
      this.Log(error, true);
    }
  }

  InitializeVideoAnalytics({player, mediaPropertySlugOrId, mediaItemId, title}) {
    try {
      if(!player) { return; }

      const GetVideoParams = () => {
        const time = player.controls.GetCurrentTime() || 0;
        const duration = player.controls.GetDuration() || 1;

        return {
          video_current_time: time,
          video_duration: duration,
          video_percent: (time / duration) * 100,
          video_title: title,
          media_item_id: mediaItemId,
          page_path: window.location.pathname
        };
      };

      let started = false;
      player.controls.RegisterVideoEventListener("play", () => {
        this.AnalyticsEvent({
          mediaPropertySlugOrId,
          eventType: !started ? "video_start" : "video_play",
          params: GetVideoParams()
        });

        started = true;
      });

      player.controls.RegisterVideoEventListener("pause", () => {
        const params = GetVideoParams();
        this.AnalyticsEvent({
          mediaPropertySlugOrId,
          eventType: params.video_percent >= 100 ? "video_complete" : "video_pause",
          params
        });
      });
    } catch(error) {
      this.Log(`Failed to initialize video analytics for ${title}`, true);
      this.Log(error, true);
    }
  }

  AnalyticsEvent = flow(function * ({mediaPropertySlugOrId, eventType, params={}}) {
    try {
      const mediaProperty = yield this.MediaProperty({mediaPropertySlugOrId});

      if(!mediaProperty) {
        return;
      }

      const metaEventMap = {
        begin_checkout: "InitiateCheckout",
        purchase: "Purchase",
        video_start: "VideoStart",
        video_play: "VideoPlay",
        video_pause: "VideoPause",
        video_complete: "VideoComplete"
      };

      yield this.LoadResource({
        key: "Analytics",
        // Ensure only one event fires per transactionID + type combo
        ttlSeconds: 30,
        id: `${mediaPropertySlugOrId}-${eventType}-${params?.transaction_id || Math.random()}`,
        Load: async () => {
          if(this.rootStore.CurrentAddress()) {
            params.user_id = this.rootStore.CurrentAddress();
          }

          let analyticsIds = (mediaProperty.metadata.analytics_ids || []);
          if(analyticsIds.length === 0) {
            analyticsIds = [
              {type: "google_analytics_id", id: "G-JV6YRZHYG5"}
            ];
          }

          for(const entry of analyticsIds) {
            try {
              switch(entry.type) {
                case "google_analytics_id":
                case "google_tag_manager_id":
                  this.Log(`Registering ${eventType} event to Google Analytics`, "warn");
                  window.gtag(
                    "event",
                    eventType,
                    params
                  );

                  break;

                case "meta_pixel_id":
                  this.Log(`Registering ${eventType} event to Meta Analytics`, "warn");
                  fbq(
                    "track",
                    metaEventMap[eventType] || eventType,
                    params
                  );

                  break;

                default:
                  break;
              }
            } catch(error) {
              this.Log(`Failed to initialize analytics for ${entry.type}`, true);
              this.Log(error, true);
            }
          }
        }
      });
    } catch(error) {
      this.Log("Failed to send analytics event " + eventType, true);
      this.Log(error, true);
    }
  });

  SetPropertyLanguage({mediaPropertyId, localizationKey, reload=false}) {
    if(localizationKey) {
      localStorage.setItem(`lang-${mediaPropertyId}`, localizationKey);
    } else {
      localStorage.removeItem(`lang-${mediaPropertyId}`);
    }

    if(reload) {
      // eslint-disable-next-line no-self-assign
      window.location.href = window.location.href;
    }
  }

  SetVideoModalInfo({videoLink, videoLinkInfo}={}) {
    if(!videoLink) {
      this.videoModalInfo = { show: false };
    } else {
      this.videoModalInfo = {
        show: true,
        videoLink: videoLink,
        videoLinkInfo: videoLinkInfo
      };
    }
  }

  SetMediaProgress = flow(function * ({mediaPropertySlugOrId, mediaItemId, progress}) {
    const mediaPropertyId = this.MediaProperty({mediaPropertySlugOrId})?.mediaPropertyId;

    if(!mediaPropertyId) { return; }

    if(!this.mediaProgress[mediaPropertyId]) {
      this.mediaProgress[mediaPropertyId] = {};
    }

    progress = parseFloat(parseFloat(progress).toFixed(5));

    const originalProgress = JSON.stringify(this.mediaProgress);

    if(progress < 0.01) {
      delete this.mediaProgress[mediaPropertyId][mediaItemId];
    } else {
      this.mediaProgress[mediaPropertyId][mediaItemId] = Math.min(1, Math.max(0, progress));
    }

    if(originalProgress === JSON.stringify(this.mediaProgress)) {
      // Nothing changed - skip
      return;
    }

    if(!this.rootStore.loggedIn) {
      this.rootStore.SetSessionStorage(
        `media-progress-${mediaPropertyId}`,
        JSON.stringify(this.mediaProgress[mediaPropertyId])
      );
      return;
    }

    yield this.rootStore.walletClient.SetProfileMetadata({
      type: "app",
      mode: "private",
      appId: this.rootStore.appId,
      key: `media-progress-${mediaPropertyId}`,
      value: JSON.stringify(this.mediaProgress[mediaPropertyId])
    });
  });

  LoadMediaProgress = flow(function * ({mediaPropertySlugOrId}) {
    const mediaPropertyId = this.MediaProperty({mediaPropertySlugOrId})?.mediaPropertyId;

    if(!mediaPropertyId) { return; }

    if(!this.rootStore.loggedIn) {
      try {
        const progress = this.rootStore.GetSessionStorageJSON(`media-progress-${mediaPropertyId}`);

        if(progress) {
          this.mediaProgress[mediaPropertyId] = progress;
        }
      } catch(error) {
        this.rootStore.Log("Error loading media progress from session storage:", true);
        this.rootStore.Log(error);
      }

      return;
    }

    yield this.LoadResource({
      key: "MediaProgress",
      id: mediaPropertyId,
      Load: async () => {
        if(!this.mediaProgress[mediaPropertyId]) {
          this.mediaProgress[mediaPropertyId] = {};
        }

        let progress = {};
        try {
          progress = JSON.parse(
            await this.rootStore.walletClient.ProfileMetadata({
              type: "app",
              mode: "private",
              appId: this.rootStore.appId,
              key: `media-progress-${mediaPropertyId}`
            })
          );
        // eslint-disable-next-line no-unused-vars
        } catch(error) {}

        this.mediaProgress[mediaPropertyId] = progress;
      }
    });
  });

  GetMediaProgress({mediaPropertySlugOrId, mediaItemId}) {
    const mediaPropertyId = this.MediaProperty({mediaPropertySlugOrId})?.mediaPropertyId || this.rootStore.currentPropertyId;

    if(!mediaPropertyId) { return; }

    return this.mediaProgress[mediaPropertyId]?.[mediaItemId];
  }

  StartDownloadJob = flow(function * ({
    mediaItem,
    filename,
    format="mp4",
    offering="default",
    representation,
    SetStatus
  }) {
    try {
      filename = filename || mediaItem.title;
      const expectedExtension = format === "mp4" ? ".mp4" : ".mov";
      if(!filename.endsWith(expectedExtension)) {
        filename = `${filename}${expectedExtension}`;
      }

      let params = {
        format,
        offering
      };

      if(representation) {
        params.representation = representation;
      }

      if(mediaItem.media_link_info) {
        if(mediaItem.media_link_info.type === "composition") {
          params.offering_type = "composition";
          params.offering = mediaItem.media_link_info.composition_key;
        } else if(!mediaItem.live_video && mediaItem.media_link_info.clip_start_time){
          params.start_ms = mediaItem.media_link_info.clip_start_time;
          params.end_ms = mediaItem.media_link_info.clip_end_time;
        }
      } else if(mediaItem.clip && !mediaItem.live_video) {
        params.start_ms = mediaItem.clip_start_time;
        params.end_ms = mediaItem.clip_end_time;
      }

      const versionHash = yield this.client.LatestVersionHash({
        versionHash: LinkTargetHash(mediaItem.media_link)
      });

      const response = yield this.rootStore.client.MakeFileServiceRequest({
        versionHash,
        path: "/call/media/files",
        method: "POST",
        headers: {
          "header-x_set_content_disposition": `attachment; filename=${filename}`,
        },
        body: params
      });

      const status = yield this.DownloadJobStatus({
        jobId: response.job_id,
        versionHash
      });

      if(status?.status === "completed") {
        return yield this.SaveDownloadJob({jobId: response.job_id, filename, versionHash});
      }

      SetStatus?.(status);

      return yield new Promise((resolve, reject) => {
        let interval = setInterval(async () => {
          const status = await this.DownloadJobStatus({jobId: response.job_id, versionHash}) || {};

          SetStatus?.(status);

          if(status?.status === "completed") {
            clearInterval(interval);
            await this.SaveDownloadJob({jobId: response.job_id, filename, versionHash});
            resolve();
          }

          if(status?.status !== "processing") {
            clearInterval(interval);
            clearInterval(interval);
            reject(status);
          }
        }, 2000);
      });
    } catch(error) {
      this.Log("Error performing download:", true);
      this.Log(error, true);

      throw error;
    }
  });

  DownloadJobStatus = flow(function * ({jobId, versionHash}) {
    return yield this.rootStore.client.MakeFileServiceRequest({
      versionHash,
      path: UrlJoin("call", "media", "files", jobId)
    });
  });

  SaveDownloadJob = flow(function * ({jobId, filename, versionHash}) {
    const downloadUrl = yield this.rootStore.client.FabricUrl({
      versionHash,
      call: UrlJoin("media", "files", jobId, "download"),
      service: "files",
      queryParams: {
        "header-x_set_content_disposition": `attachment; filename="${filename}"`
      }
    });

    const a = document.createElement("a");
    a.href = downloadUrl;
    a.target = "_self";
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  // Search
  LoadAISearchOptions = flow(function * ({mediaPropertySlugOrId}) {
    const mediaProperty = this.MediaProperty({mediaPropertySlugOrId});

    if(!mediaProperty) { return; }

    this.aiSearchTrackOptions = yield this.LoadResource({
      key: "LoadAISearchOptions",
      id: mediaPropertySlugOrId,
      Load: (flow(function * () {
        const searchSettings = mediaProperty.metadata.search?.ai_options;

        // Determine tracks to query for and highest value for max results
        let maxResults = 50;
        let maxResultsPerTrack = {};
        const tracks = searchSettings.advanced_search_options.map(spec => {
          if(spec.max_options) {
            maxResults = Math.max(maxResults, spec.max_options || 0);
            maxResultsPerTrack[spec.track] = spec.max_options;
          }

          return spec.track;
        });

        const response = yield this.rootStore.mediaStore.QueryAIAPI({
          server: "ai-04",
          objectId: searchSettings.index_id,
          path: UrlJoin("vector_store", "spaces", searchSettings.index_id, "stats"),
          queryParams: {
            max_results: maxResults,
            tracks,
            debug: true
          }
        });

        let options = {};
        Object.keys(response?.tags?.tracks || {}).forEach(track => {
          const histogram = response.tags.tracks[track].histogram || {};
          let trackOptions = Object.keys(histogram)
            .sort((a, b) => histogram[a] > histogram[b] ? -1 : 1);

          if(maxResultsPerTrack[track]) {
            trackOptions = trackOptions.slice(0, maxResultsPerTrack[track]);
          }
          options[track] = [...trackOptions]
            .sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1);
        });

        return options;
      })).bind(this)
    });
  });

  ClipSearch = flow(function * ({mediaPropertySlugOrId, query, start=0, limit=50}) {
    this.ClearAISearchResults();

    const mediaProperty = this.MediaProperty({mediaPropertySlugOrId});

    if(!mediaProperty) { return; }

    const searchSettings = mediaProperty.metadata.search.ai_options;

    let {contents, versionHashes} = yield this.LoadResource({
      key: "ClipSearch",
      id: `clip-search-${query}-${start}-${limit}-${JSON.stringify(this.searchOptions.tracks || {})}`,
      ttlSeconds: 30,
      Load: async () => {
        const {contents} = (await this.rootStore.mediaStore.QueryAIAPI({
          server: "ai-04",
          method: "POST",
          objectId: searchSettings.index_id,
          path: UrlJoin("vector_search", searchSettings.index_id, "clip_search"),
          headers: {
            "Content-Type": "application/json"
          },
          queryParams: {
            terms: query,
            start,
            limit,
            clips: true,
            clip_include_source_tags: true,
            get_chunks: true,
            max_total: 100,
            debug: true
          },
          body: {
            text_filters: Object.keys(this.searchOptions.tracks || {})
              .map(track => ({
                query: this.searchOptions.tracks[track],
                track,
                target: "tag"
              }))
              .filter(filter => filter.query)
          }
        })) || {};

        const objectIds = contents
          .map(result => result.id)
          .filter((x, i, a) => a.findIndex(q => q === x) === i);

        let versionHashes = {};
        await Promise.all(
          objectIds.map(async objectId => {
            try {
              versionHashes[objectId] = await this.client.LatestVersionHash({objectId});
              // eslint-disable-next-line no-unused-vars
            } catch(error) {}
          })
        );

        return {
          contents,
          versionHashes
        };
      }
    });

    const versionHash = yield this.client.LatestVersionHash({objectId: searchSettings.index_id});
    const baseUrl = yield this.client.Rep({
      versionHash,
      rep: "frame",
      channelAuth: true,
      queryParams: {
        ignore_trimming: true
      }
    });

    let media = {};
    const mediaIds = contents.map((result, index) => {
      let imageUrl = new URL(baseUrl);
      imageUrl.pathname = result.image_url.split("?")[0];

      const params = new URLSearchParams(result.image_url.split("?")[1]);
      params.keys().forEach(key => imageUrl.searchParams.set(key, params.get(key)));

      const mediaId = `msch${this.client.utils.B58(`${query}::${index}`)}`;
      let versionHash = versionHashes[result.id];

      const mediaItemIds = this.objectIdToMediaIdsMap[result.id] || [];
      const authorized = !!versionHash;

      media[mediaId] = {
        isSearchResult: true,
        searchResultScore: result.score,
        id: mediaId,
        mediaItemIds,
        objectId: result.id,
        public: authorized,
        authorized,
        catalog_title: result.name,
        title: result.name,
        subtitle: "",
        description: "",
        description_rich_text: "",
        headers: [],
        tags: [],
        type: "media",
        media_type: "Video",
        resolvedPermissions: {
          authorized,
          purchasable: false
        },
        media_link: {
          objectId: result.id,
          "/": `/qfab/${versionHash}/meta/public/asset_metadata`
        },
        media_link_info: {
          name: result.name,
          type: "clip",
          clip_start_time: result.start_time / 1000,
          clip_end_time: result.end_time / 1000
        },
        thumbnail_image_landscape: {
          url: imageUrl
        }
      };

      return mediaId;
    });

    this.aiSearchMedia = media;

    this.SaveSearchQuery({mode: "clip", query});

    this.aiSearchResultMediaIds = mediaIds;

    return mediaIds;
  });

  LoadSearchQueries = flow(function * ({mediaPropertySlugOrId}) {
    if(!this.rootStore.loggedIn) { return; }

    try {
      const queries = yield this.rootStore.walletClient.ProfileMetadata({
        type: "app",
        appId: this.rootStore.appId,
        mode: "private",
        key: `search-queries-${mediaPropertySlugOrId}`
      });

      if(queries) {
        this.previousSearchQueries = JSON.parse(this.client.utils.FromB64(queries));
      }
    } catch(error) {
      console.error("Failed loading previous search queries");
      console.error(error);
    }
  });

  SaveSearchQuery = flow(function * ({mode, query}) {
    if(!this.rootStore.loggedIn || !mode || !query) { return; }

    const initialQueries = JSON.stringify(this.previousSearchQueries);

    if(!this.previousSearchQueries) {
      this.previousSearchQueries = {};
    }

    this.previousSearchQueries[mode] = [
      query,
      ...(this.previousSearchQueries[mode] || [])
    ]
      .filter(q => q)
      .filter((x, i, a) => a.findIndex(q => q === x) === i)
      .slice(0, 10);

    if(JSON.stringify(this.previousSearchQueries) === initialQueries) {
      // No change
      return;
    }

    yield this.rootStore.walletClient.SetProfileMetadata({
      type: "app",
      appId: this.rootStore.appId,
      mode: "private",
      key: `search-queries-${this.rootStore.currentPropertyId}`,
      value: this.rootStore.client.utils.B64(
        JSON.stringify(this.previousSearchQueries || {})
      )
    });
  });
}

export default MediaPropertyStore;
