import SectionStyles from "@/assets/stylesheets/media_properties/property-section.module.scss";

import React, {useEffect, useState} from "react";
import {observer} from "mobx-react";
import {Link, Redirect, useHistory, useRouteMatch} from "react-router-dom";
import {mediaPropertyStore, rootStore} from "@/stores";
import MediaCard, {ButtonCard} from "@/components/properties/MediaCards";
import UrlJoin from "url-join";
import ImageIcon from "@/components/common/ImageIcon";
import {
  Button,
  Carousel,
  PageBackground,
  PageContainer,
  PageHeader,
  RenderAction
} from "@/components/properties/Common";

import RightArrow from "@/assets/icons/right-arrow.svg";
import {NFTInfo, ScrollTo, SetImageUrlDimensions} from "@/utils/Utils";
import {LoginGate} from "@/components/common/LoginGate";
import {
  CreateMediaPropertyPurchaseParams,
  MediaItemImageUrl,
  MediaPropertyBasePath
} from "@/utils/MediaPropertyUtils";
import Filters, {AttributeFilter} from "@/components/properties/Filters";
import {FormatPriceString} from "@/components/common/UIComponents";
import {MediaPropertyPageContent} from "@/components/properties/MediaPropertyPage";

import LeftArrow from "@/assets/icons/left-arrow.svg";
import PoweredByImage from "@/assets/images/apps/Eluvio.png";
import RokuImage from "@/assets/images/apps/roku.png";
import AndroidImage from "@/assets/images/apps/android.png";
import LGImage from "@/assets/images/apps/lg-content-store.png";
import AppleImage from "@/assets/images/apps/apple.png";
import SamsungImage from "@/assets/images/apps/samsung.png";

const S = (...classes) => classes.map(c => SectionStyles[c] || "").join(" ");

const GridContentColumns = ({aspectRatio, pageWidth, cardFormat, cardSize}) => {
  if(cardFormat === "button_vertical") {
    return Math.round(pageWidth / 425);
  } else if(cardFormat === "button_horizontal") {
    return Math.floor(pageWidth / 600) || 1;
  }

  let cardWidth = Math.min(
    0.75 * pageWidth,
    parseInt(
      window.getComputedStyle(document.body)
        .getPropertyValue(`--property-section-card-width-${cardSize || "medium"}`)
    )
  );

  if(rootStore.pageWidth < 500) {
    return 1;
  }

  if(["landscape", "mixed"].includes(aspectRatio?.toLowerCase())) {
    return Math.round(pageWidth / cardWidth);
  } else {
    cardWidth = cardWidth * 2 / 3;
    return Math.round(pageWidth / cardWidth);
  }
};

// Resolve content that should appear in the section
const SectionContent = async ({match, section, mediaListId, activeFilters}) => {
  if(!section) {
    return [];
  }

  if(
    section.visibility === "authenticated" && !rootStore.loggedIn ||
    section.visibility === "unauthenticated" && rootStore.loggedIn
  ) {
    return [];
  }

  let content = (await mediaPropertyStore.MediaPropertySectionContent({
    mediaPropertySlugOrId: match.params.mediaPropertySlugOrId,
    pageSlugOrId: match.params.pageSlugOrId,
    sectionSlugOrId: mediaListId || section.id,
    mediaListSlugOrId: mediaListId,
    filterOptions: activeFilters
  })) || [];

  let sectionPermissions = mediaPropertyStore.ResolvePermission({
    ...match.params,
    sectionSlugOrId: !mediaListId && section.id,
    mediaListSlugOrId: mediaListId
  });

  if(
    content.length === 0 ||
    sectionPermissions.authorized === false &&
    sectionPermissions.behavior === mediaPropertyStore.PERMISSION_BEHAVIORS.HIDE
  ) {
    return [];
  }

  return content;
};

const Actions = observer(({sectionId, sectionItemId, sectionItem, actions, className=""}) => {
  actions = (actions || [])
    .filter(action => mediaPropertyStore.ActionVisible({
      visibility: action.visibility,
      behavior: action.behavior,
      permissions: action.permissions
    }));

  if(actions.length === 0) { return null; }

  return (
    <div className={[S("actions"), className].join(" ")}>
      {
        actions.map(action =>
          <RenderAction
            key={action.id}
            action={action}
            sectionId={sectionId}
            sectionItemId={sectionItemId}
            sectionItem={sectionItem}
            Component={params =>
              <Button
                {...params}
                icon={action.button.icon?.url}
                className={S("action", action.button_style ? `action--${action.button_style}` : "")}
                styles={action.button}
              >
                { action.button.text }
              </Button>
            }
          />
        )
      }
    </div>
  );
});

export const MediaPropertyPurchaseGatePage = observer(({settings, permissions}) => {
  const match = useRouteMatch();
  const purchasableItems = (permissions.permissionItemIds || [])
    .map(permissionItemId =>
      mediaPropertyStore.permissionItems[permissionItemId]
    )
    .filter(item => item.purchasable && item.purchaseAuthorized)
    .map(item => {
      const marketplace = rootStore.marketplaces[item.marketplace?.marketplace_id];
      const marketplaceItem = marketplace?.items?.find(({sku}) => sku === item.marketplace_sku);

      if(!marketplaceItem) { return; }

      const itemInfo = NFTInfo({item: marketplaceItem});
      const params = new URLSearchParams(location.search);

      params.set(
        "p",
        CreateMediaPropertyPurchaseParams({
          type: "purchase",
          id: item.id,
          permissionItemIds: [item.id]
        })
      );

      return {
        ...item,
        display: {
          ...item.display,
          title: item.title || marketplaceItem.name,
          subtitle: item.subtitle,
          description: item.description
        },
        price: FormatPriceString(marketplaceItem.price, {stringOnly: true}),
        imageUrl: (item.use_custom_image && item.image?.url) ||
          marketplaceItem.image?.url ||
          itemInfo?.mediaInfo?.imageUrl,
        textDisplay: "all",
        linkPath: `${match.url}?${params.toString()}`,
        buttonText: settings.card_button_text || rootStore.l10n.actions.select,
        aspectRatio: "square"
      };
    })
    .filter(item => item);

  return (
    <PageContainer className={S("page", "purchase-gate-page")}>
      <div className={S("hero-section")}>
        <PageBackground
          display={settings}
          className={S("hero-section__background")}
          imageClassName={S("hero-section__background-image")}
          videoClassName={S("hero-section__background-video")}
        />
        <div
          className={S("hero-section__content", "hero-section__content--active")}
        >
          <PageHeader
            display={settings}
            descriptionMaxLines={100}
            className={S("hero-section__header")}
          />
        </div>
        {
          purchasableItems.length === 0 ? null :
            <div className={S("purchase-gate-page__content")}>
              <MediaGrid
                wrapTitles
                aspectRatio="Square"
                cardFormat="button_vertical"
                justification={settings.position?.toLowerCase() || "left"}
                content={purchasableItems}
                ContentComponent={({item, ...props}) =>
                  <ButtonCard
                    {...props}
                    {...item}
                    orientation="vertical"
                    key={item.id}
                  />
                }
              />
            </div>
        }
        <MediaPropertyPageContent
          params={{mediaPropertySlugOrId: match.params.mediaPropertySlugOrId}}
          sections={settings.sections}
        />
      </div>
    </PageContainer>
  );
});

export const MediaPropertyHeroSection = observer(({section}) => {
  const [contentRefs, setContentRefs] = useState({});
  const [activeIndex, setActiveIndex] = useState(0);
  const [minHeight, setMinHeight] = useState(undefined);

  const heroItems = section.hero_items
    .filter(item =>
      (item.permissions?.behavior === mediaPropertyStore.PERMISSION_BEHAVIORS.SHOW_IF_UNAUTHORIZED && !item.authorized) ||
      (item.permissions?.behavior !== mediaPropertyStore.PERMISSION_BEHAVIORS.SHOW_IF_UNAUTHORIZED && item.authorized)
    );
  const activeItem = heroItems[activeIndex];

  // Monitor size of hero content so min height can be properly set
  useEffect(() => {
    const resizeHandler = new ResizeObserver(elements => {
      if(elements.length !== heroItems.length) { return; }

      setMinHeight(
        Math.max(...(Object.values(contentRefs).map(element => element?.getBoundingClientRect()?.height || 0) || []))
      );
    });

    Object.values(contentRefs).forEach(element => element && resizeHandler.observe(element));

    return () => {
      resizeHandler.disconnect();
    };
  }, [contentRefs]);

  if(
    (section.permissions?.behavior !== mediaPropertyStore.PERMISSION_BEHAVIORS.SHOW_IF_UNAUTHORIZED && !section.authorized) ||
    (section.permissions?.behavior === mediaPropertyStore.PERMISSION_BEHAVIORS.SHOW_IF_UNAUTHORIZED && section.authorized) ||
    heroItems.length === 0
  ) {
    return null;
  }

  if(heroItems.length === 0) {
    return null;
  }

  return (
    <div
      style={!section.allow_overlap || minHeight === undefined || !Number.isFinite(minHeight) ? {} : {minHeight}}
      data-section-id={section.id}
      className={S("hero-section")}
    >
      <PageBackground
        key={`background-${activeIndex}`}
        display={activeItem?.display}
        className={S("hero-section__background")}
        imageClassName={S("hero-section__background-image")}
        videoClassName={S("hero-section__background-video")}
      />
      {
        heroItems.map((heroItem, index) =>
          <div
            ref={element => {
              if(!element || contentRefs[heroItem.id] === element) { return; }

              setContentRefs({...contentRefs, [heroItem.id]: element});
            }}
            style={activeIndex === index ? {} : {position: "absolute", opacity: 0, userSelect: "none"}}
            key={`content-${heroItem.id}`}
            className={
              S(
                "hero-section__content",
                `hero-section__content--${heroItem.display?.position?.toLowerCase() || "left"}`,
                activeIndex === index ? "hero-section__content--active" : ""
              )
            }
          >
            {
              heroItems.length < 2 ? null :
                <button
                  disabled={activeIndex === 0}
                  onClick={() => setActiveIndex(Math.max(0, activeIndex - 1))}
                  className={S("hero-section__arrow", "hero-section__arrow--previous")}
                >
                  <ImageIcon label="Previous Page" icon={LeftArrow}/>
                </button>
            }
            <PageHeader
              display={heroItem.display}
              className={S("hero-section__header")}
            >
              <Actions
                actions={heroItem?.actions}
                sectionId={section.id}
                sectionItemId={heroItem.id}
                sectionItem={heroItem}
                className={S("hero-section__actions")}
              />
            </PageHeader>
            {
              heroItems.length < 2 ? null :
                <button
                  disabled={activeIndex === heroItems.length - 1}
                  onClick={() => setActiveIndex(Math.min(heroItems.length - 1, activeIndex + 1))}
                  className={S("hero-section__arrow", "hero-section__arrow--next")}
                >
                  <ImageIcon label="Next Page" icon={RightArrow}/>
                </button>
            }
          </div>
        )
      }
    </div>
  );
});

export const MediaPropertySectionContainer = observer(({section, isMediaPage, sectionClassName=""}) => {
  const match = useRouteMatch();
  const [filter, setFilter] = useState("");
  const [hasContent, setHasContent] = useState(false);

  useEffect(() => {
    // Check to see if any subsections have visible content
    Promise.all(
      section.sections.map(sectionId =>
        SectionContent({
          match,
          section: mediaPropertyStore.MediaPropertySection({...match.params, sectionSlugOrId: sectionId}),
        })
      )
    ).then(results => setHasContent(!!results.find(result => result?.length > 0)));
  }, [match.params]);

  const hasTitle = !!section.display.title || !!section.display.subtitle;
  const hasTags = (section.filter_tags || []).length > 0;

  if(!hasContent) {
    // No available content in any child sections - hide
    return null;
  }

  return (
    <>
      {
        !hasTitle && !hasTags ? null :
          <div
            className={
              [
                S(
                  "section-container",
                  `section-container--padding-${section.display.padding || "md"}`,
                  "container-section",
                  `container-section--${section.display.justification || "left"}`
                ),
                sectionClassName
              ].join(" ")
            }
          >
            <div className={S("section", `section--${section.display.justification || "left"}`)}>
              {
                !section.display.title ? null :
                  <div className={S("section__title-container")}>
                    {
                      !section.display.title ? null :
                        <h2 className={[S("section__title"), "_title"].join(" ")}>
                          {
                            !section.display.title_icon ? null :
                              <img src={section.display.title_icon.url} alt="Icon" className={S("section__title-icon")}/>
                          }
                          {section.display.title}
                        </h2>
                    }
                  </div>
              }
              {
                !section.display.subtitle ? null :
                  <h2 className={S("section__subtitle")}>
                    {section.display.subtitle}
                  </h2>
              }
              {
                !hasTags ? null :
                  <div className={S("container-section__filter-container")}>
                    <AttributeFilter
                      className={S("container-section__filter")}
                      attributeKey="tag"
                      filterOptions={
                        [
                          "",
                          ...section.filter_tags
                        ].map(value => ({value}))
                      }
                      variant={section.filter_options?.primary_filter_style}
                      activeFilters={{attributes: {tag: filter}}}
                      SetActiveFilters={activeFilters => setFilter(activeFilters?.attributes?.tag)}
                    />
                  </div>
              }
            </div>
          </div>

      }
      {
        section.sections.map(sectionId => {
          const subsection = mediaPropertyStore.MediaPropertySection({...match.params, sectionSlugOrId: sectionId});

          if(filter && !subsection?.tags?.includes(filter)) {
            return null;
          }

          return (
            <MediaPropertySection
              key={`section-${sectionId}-${filter}`}
              sectionId={sectionId}
              isMediaPage={isMediaPage}
              className={sectionClassName}
            />
          );
        })
      }
    </>
  );
});

export const MediaGrid = observer(({
  content,
  ContentComponent,
  isSectionContent=false,
  aspectRatio,
  textDisplay="all",
  justification="left",
  textJustification="left",
  cardFormat="vertical",
  cardSize="medium",
  cardTheme,
  hoverCardDisplay,
  defaultButtonText,
  wrapTitles=false,
  className="",
  navContext,
}) => {
  const [containerElement, setContainerElement] = useState(null);
  const match = useRouteMatch();
  aspectRatio = aspectRatio?.toLowerCase() || "mixed";

  const columns = GridContentColumns({
    aspectRatio,
    pageWidth: rootStore.pageWidth,
    cardFormat,
    cardSize
  });

  if(!cardTheme && !hoverCardDisplay) {
    const settings = mediaPropertyStore.CardTheme({...match.params});
    cardTheme = cardTheme || settings.cardTheme;
    hoverCardDisplay = hoverCardDisplay || settings.hoverCardDisplay;
  }

  const gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
  const lcm = (a, b) =>  a / gcd(a, b) * b;

  const remainder = content.length % columns;
  let gridTemplateAreas = "";
  let gridTemplateColumns = "1fr ".repeat(columns);
  for(let row = 0; row < Math.ceil(content.length / columns); row++) {
    const startIndex = (row) * columns;

    if(justification === "center" && remainder !== 0) {
      const remainder = content.length % columns;
      // Get LCM of remainder, try to get an equal number of empty slots on either side
      let numColumns = lcm(columns, remainder);
      let columnsPerCard = numColumns / columns;
      let numDots = (numColumns - columnsPerCard * remainder) / 2;

      if(parseInt(numDots) !== numDots) {
        // Unequal empty per side, adjust
        numColumns *= 2;
        columnsPerCard = numColumns / columns;
        numDots = (numColumns - columnsPerCard * remainder) / 2;
      }

      gridTemplateColumns = "1fr ".repeat(numColumns);
      if(startIndex + columns < content.length) {
        // Not last row, fill up
        gridTemplateAreas += `'${[...new Array(columns)].map((_, i) => `card-${startIndex + i} `.repeat(columnsPerCard)).join(" ")}'`;
      } else {
        // Last row
        const startDots = ". ".repeat(Math.floor(numDots));
        const endDots = ". ".repeat(Math.ceil(numDots));
        gridTemplateAreas += `'${startDots} ${[...new Array(remainder)].map((_, i) => `card-${startIndex + i} `.repeat(columnsPerCard)).join(" ")} ${endDots}'`;
      }
    } else if(justification === "left" || startIndex + columns <= content.length) {
      // Not the last row, left justified, or fully filled
       gridTemplateAreas += `'${[...new Array(columns)].map((_, i) => `card-${startIndex + i}`).join(" ")}'`;
    } else if(justification === "right") {
      const remainder = content.length - startIndex;
      const emptySpots = columns - remainder;

      // Right just - fill left spots with empty cells
      gridTemplateAreas += `'${". ".repeat(emptySpots)} ${[...new Array(remainder)].map((_, i) => `card-${startIndex + i}`).join(" ")}'`;
    }
  }


  const padding = parseInt(
    window.getComputedStyle(containerElement || document.body)
      .getPropertyValue("--property-page-padding") || 0
  );

  const gap = parseInt(
    window.getComputedStyle(containerElement || document.body)
      .getPropertyValue("gap") || 0
  );

  return (
    <div
      ref={setContainerElement}
      // Re-render when size is changed to avoid card resizing animation
      key={`grid-${gridTemplateColumns}-${padding}-${columns}-${gap}`}
      style={{
        gridTemplateColumns,
        gridTemplateAreas,
        // Calculate card width - 100vw - page padding - gap between cards
        "--max-card-width": `min(1000px, calc((100vw - (2 * ${padding}px) - (${columns - 1} * ${gap || 0}px)) / ${columns})`
      }}
      className={[S(
        "section__content",
        "section__content--grid",
        aspectRatio && aspectRatio !== "mixed" ?
          `section__content--${aspectRatio}` :
          "section__content--flex",
        `section__content--${justification || "left"}`
      ), className].join(" ")}
    >
      {
        content.map((item, index) =>
          ContentComponent ?
            <ContentComponent
              key={`section-item-${item?.id || index}`}
              item={item}
              style={{
                gridArea: `card-${index}`
              }}
            /> :
            <MediaCard
              size={!aspectRatio || aspectRatio === "mixed" ? "mixed" : ""}
              format={cardFormat || "vertical"}
              key={`section-item-${item.id}`}
              variants={cardTheme?.variants}
              sectionItem={isSectionContent ? item : undefined}
              mediaItem={isSectionContent ? undefined : item}
              textDisplay={textDisplay}
              aspectRatio={aspectRatio}
              textJustification={textJustification}
              wrapTitle={wrapTitles}
              buttonText={item?.card_button_text || defaultButtonText}
              navContext={navContext}
              style={{
                gridArea: `card-${index}`,
                ...(cardTheme?.css || {})
              }}
              hoverCardDisplay={hoverCardDisplay}
              centered={
                (MediaItemImageUrl({
                  mediaItem: item,
                  display: item,
                  aspectRatio
                }))?.imageAspectRatio !== "landscape"
              }
            />
        )
      }
    </div>
  );
});

const SectionContentBanner = observer(({section, content, navContext}) => {
  return (
    <div
      className={S(
        "section__content",
        "section__content--banner",
        `section__content--${section.display.justification || "left"}`,
        `section__content--banner--spacing-${section.display.gap || "md"}`
      )}
    >
      {
        content.map(sectionItem =>
          <MediaCard
            format="banner"
            key={`section-item-${sectionItem.id}`}
            sectionItem={sectionItem}
            textDisplay={section.display.content_display_text}
            aspectRatio={section.display.aspect_ratio}
            textJustification={section.display.text_justification}
            buttonText={sectionItem?.card_button_text || section.display.card_default_button_text}
            navContext={navContext}
            fullBleed={section.display.full_bleed}
          />
        )
      }
    </div>
  );
});

const SectionContentCarousel = observer(({section, content, navContext}) => {
  const match = useRouteMatch();
  const {hoverCardDisplay, cardTheme} = mediaPropertyStore.CardTheme({
    ...match.params,
    sectionSlugOrId: section.id
  });

  content = content.slice(0, 100);

  return (
    <Carousel
      className={S(
        "section__content",
        "section__content--carousel",
        `section__content--${section.display.aspect_ratio?.toLowerCase()}`,
        `section__content--${section.display.justification || "left"}`
      )}
      arrowClassName={S("section__carousel-arrow")}
      leftArrowClassName={S("section__carousel-arrow--previous")}
      rightArrowClassName={S("section__carousel-arrow--next")}
      slidesPerPage={({imageDimensions, swiper}) =>
        // If aspect ratio is consistent, we can have arrows navigate an exact page at a time
        section.display.aspect_ratio && section.display.aspect_ratio !== "Mixed" ?
          Math.floor((swiper?.width || rootStore.pageWidth - 200) / imageDimensions.width) :
          rootStore.pageWidth > 1400 ? 3 : rootStore.pageWidth > 1000 ? 2 : 1
      }
      swiperOptions={{
        spaceBetween: 20
      }}
      initialImageDimensions={{height: 400, width: 400}}
      content={content}
      RenderSlide={({item, setImageDimensions}) =>
        <MediaCard
          size={!section.display.aspect_ratio || section.display.aspect_ratio === "Mixed" ? "carousel-mixed" : "fixed"}
          key={`media-card-${item.id}`}
          hoverCardDisplay={hoverCardDisplay}
          hoverCardSideBuffer={35}
          variants={cardTheme?.variants}
          setImageDimensions={setImageDimensions}
          sectionItem={item}
          textDisplay={section.display.content_display_text}
          textJustification={section.display.text_justification}
          aspectRatio={section.display.aspect_ratio}
          wrapTitle={section.display.wrap_titles}
          format={section.display.card_style || "vertical"}
          style={cardTheme?.css}
          buttonText={item?.card_button_text || section.display.card_default_button_text}
          navContext={navContext}
        />
      }
    />
  );
});

const SectionContentGrid = observer(({section, content, navContext}) => {
  const match = useRouteMatch();
  const aspectRatio = section.display.aspect_ratio?.toLowerCase();
  const {hoverCardDisplay, cardTheme} = mediaPropertyStore.CardTheme({
    ...match.params,
    sectionSlugOrId: section.id
  });

  return (
    <MediaGrid
      content={content}
      isSectionContent
      cardTheme={cardTheme}
      aspectRatio={aspectRatio}
      textDisplay={section.display.content_display_text}
      justification={section.display.justification}
      textJustification={section.display.text_justification}
      wrapTitles={section.display.wrap_titles}
      defaultButtonText={section.display.card_default_button_text}
      cardStyle={section.display.card_style}
      hoverCardDisplay={hoverCardDisplay}
      navContext={navContext}
      cardFormat={section.display.card_style}
      cardSize={section.display.card_size}
    />
  );
});

export const SectionResultsGroup = observer(({
  ContentComponent,
  section,
  groupBy,
  label,
  results,
  sort=false,
  wrapTitles=false,
  navContext
}) => {
  if(label && groupBy === "__date") {
    const date = new Date(label);
    const userTimezoneOffset = date.getTimezoneOffset() * 60000;

    label = new Date(date.getTime() + userTimezoneOffset)
      .toLocaleDateString(rootStore.preferredLocale, { weekday:"long", year: "numeric", month: "long", day: "numeric"});
  }

  let aspectRatio;
  if(!section) {
    results.forEach(result => {
      if(aspectRatio === "mixed") {
        return;
      }

      let {imageAspectRatio} = MediaItemImageUrl({
        mediaItem: result.mediaItem
      });

      if(!aspectRatio) {
        aspectRatio = imageAspectRatio;
      } else if(aspectRatio !== imageAspectRatio) {
        aspectRatio = "mixed";
      } else {
        aspectRatio = imageAspectRatio;
      }
    });
  }

  if(sort) {
    // Sort results by start time
    results = [...results].sort((a, b) => {
      if(a?.mediaItem?.start_time) {
        if(b?.mediaItem?.start_time) {
          if(a.mediaItem.start_time !== b.mediaItem.start_time) {
            return a.mediaItem.start_time < b.mediaItem.start_time ? -1 : 1;
          } else {
            // Equal start times - sort by catalog title
            return a.catalog_title || a.title > b.catalog_title || b.title ? 1 : -1;
          }
        } else {
          return -1;
        }
      } else if(b?.mediaItem?.start_time) {
        return 1;
      } else {
        // No start times - sort by catalog title
        return a.catalog_title || a.title > b.catalog_title || b.title ? 1 : -1;
      }
    });
  }

  return (
    <>
      {
        !label ? null :
          <h2 className={[S("section__group-title"), "_title"].join(" ")}>
            { label }
          </h2>
      }
      {
        section ?
          <ContentComponent
            section={section}
            content={results}
            navContext={navContext}
          /> :
          <MediaGrid
            wrapTitles={wrapTitles}
            content={results.map(result => result.mediaItem || result)}
            aspectRatio={aspectRatio === "Mixed" ? undefined : aspectRatio}
            navContext={navContext}
          />
      }
    </>
  );
});

const SectionBackgroundStyle = section => {
  const backgroundImage = rootStore.pageWidth <= 850 ?
    section.display.inline_background_image_mobile?.url :
    section.display.inline_background_image?.url;

  let style = {};
  if(backgroundImage) {
    style = {
      backgroundImage: `url(${SetImageUrlDimensions({url: backgroundImage, width: rootStore.fullscreenImageWidth})})`
    };
  } else if(
    section.display.inline_background_color ||
    (section.display.inline_background_gradient && section.display.inline_background_color_2)
  ) {
    const color1 = section.display.inline_background_color || "transparent";
    const color2 = section.display.inline_background_color_2 || "transparent";
    const gradient = section.display.inline_background_gradient;

    if(!gradient) {
      style = {
        backgroundColor: section.display.inline_background_color
      };
    } else if(gradient === "vertical") {
      style = {
        background: `linear-gradient(${color1}, ${color2})`,
      };
    } else {
      style = {
        background: `linear-gradient(to right, ${color1}, ${color2})`,
      };
    }
  }

  return style;
};

export const MediaPropertySpacerSection = observer(({section, className=""}) => {
  if(!section) { return; }

  let style = SectionBackgroundStyle(section);

  style.paddingTop = section.display.padding_top || 20;
  style.paddingBottom = section.display.padding_bottom || 20;

  const separatorColor = CSS.supports("color", section.display.spacer_color) ?
    section.display.spacer_color :
    "var(--property-text-secondary)";

  return (
    <div
      data-section-id={section.id}
      style={style}
      className={[S(
        "section-container",
        "section-container--spacer",
        section.display.spacer_full_bleed ? "section-container--full-bleed" : ""
      ), className].join(" ")}
    >
      <div
        style={{
          height: section.display.spacer_thickness || 0,
          backgroundColor: separatorColor
        }}
        className={S("section-container__separator")}
      />
    </div>
  );
});

const AppLinks = observer(() => {
  return (
    <div className={S("app-links")}>
      <ImageIcon icon={PoweredByImage} label="Powered by the Eluvio Content Fabric" className={S("app-links__powered-by")} />
      <div className={S("app-links__links")}>
        <a
          href="https://apps.apple.com/us/app/eluvio-media-wallet/id1591550411"
          target="_blank"
          rel="noopener noreferrer"
          className={S("app-links__link")}
        >
          <ImageIcon icon={AppleImage} label="Download on Apple TV"/>
        </a>
        <a
          href="https://play.google.com/store/apps/details?id=app.eluvio.wallet"
          target="_blank"
          rel="noopener noreferrer"
          className={S("app-links__link")}
        >
          <ImageIcon icon={AndroidImage} label="Get it on Google Play"/>
        </a>
        <a
          href="https://channelstore.roku.com/en-gb/details/6fdb7c67cc944e0db2bad6c3f472beaf:406eb61dd4c5ea8334e27098831e89dc/eluvio-media-wallet"
          target="_blank"
          rel="noopener noreferrer"
          className={S("app-links__link")}
        >
          <ImageIcon icon={RokuImage} label="Available on Roku"/>
        </a>
        <a
          href="https://us.lgappstv.com/main/tvapp/detail?appId=1273688"
          target="_blank"
          rel="noopener noreferrer"
          className={S("app-links__link")}
        >
          <ImageIcon icon={LGImage} label="Available on LG Content Store"/>
        </a>
        <a
          href="https://www.samsung.com/us/tvs/smart-tv/samsung-tv-apps-detail/?appId=3202506040182"
          target="_blank"
          rel="noopener noreferrer"
          className={S("app-links__link")}
        >
          <ImageIcon icon={SamsungImage} label="Available on Samsung TV Plus"/>
        </a>
      </div>
    </div>
  );
});

// This renders the actual items within the section. May be grouped
const SectionItems = observer(({section, displayFormat, activeFilters, groupBy}) => {
  const match = useRouteMatch();
  const [sectionContent, setSectionContent] = useState(undefined);

  useEffect(() => {
    if(!section) { return; }

    SectionContent({
      match,
      section,
      mediaListId: match.params.mediaListSlugOrId,
      activeFilters,
      groupBy
    })
      .then(setSectionContent);
  }, [match.params, activeFilters]);

  if(!sectionContent || sectionContent.length === 0) {
    return <div className={S("section__content--empty")} />;
  }

  let ContentComponent;
  switch(displayFormat || section.display?.display_format?.toLowerCase()) {
    case "carousel":
      ContentComponent = SectionContentCarousel;
      break;
    case "banner":
      ContentComponent = SectionContentBanner;
      break;
    default:
      ContentComponent = SectionContentGrid;
      break;
  }

  if(!groupBy) {
    return (
      <ContentComponent
        section={section}
        content={sectionContent}
        navContext={section.id}
        key={`content-${JSON.stringify(activeFilters)}`}
      />
    );
  }

  let groupedContent, groups;
  if(groupBy) {
    groupedContent = mediaPropertyStore.GroupContent({
      content: sectionContent,
      groupBy,
      excludePast: false
    });

    groups = Object.keys(groupedContent || {}).filter(attr => attr !== "__other");
    if(groupBy === "__date") {
      groups = [...groups].sort();
    } else if(groupBy !== "__media-type") {
      const tags = mediaPropertyStore.GetMediaPropertyAttributes({...match.params})?.[groupBy]?.tags || [];

      groups = [...groups].sort((a, b) => {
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
  }

  return (
    <>
      {
        groups.map(attribute =>
          <SectionResultsGroup
            ContentComponent={ContentComponent}
            key={`results-${attribute}`}
            section={section}
            groupBy={groupBy}
            label={Object.keys(groupedContent || {}).length > 1 ? attribute : ""}
            results={groupedContent?.[attribute]}
            navContext={section.id}
          />
        )
      }
      {
        !groupedContent.__other ? null :
          <SectionResultsGroup
            ContentComponent={ContentComponent}
            section={section}
            label={Object.keys(groupedContent || {}).length > 1 ? "Other" : ""}
            results={groupedContent?.__other}
            navContext={section.id}
          />
      }
    </>
  );
});

export const MediaPropertySection = observer(({sectionId, mediaListId, isMediaPage, className = ""}) => {
  const match = useRouteMatch();
  let navContext = new URLSearchParams(location.search).get("ctx");
  const [allContentLength, setAllContentLength] = useState(0);

  const [activeFilters, setActiveFilters] = useState({
    attributes: {},
    mediaType: undefined
  });

  const section = mediaPropertyStore.MediaPropertySection({
    mediaPropertySlugOrId: match.params.mediaPropertySlugOrId,
    sectionSlugOrId: sectionId,
    mediaListSlugOrId: mediaListId
  });

  const filtersActive = activeFilters.mediaType || activeFilters.schedule || Object.keys(activeFilters.attributes).length > 0;

  useEffect(() => {
    if(!section) { return; }

    SectionContent({match, section, mediaListId, activeFilters})
      .then(content => {
        if(!filtersActive) {
          setAllContentLength(content.length);
        }
      });
  }, [match.params, sectionId, mediaListId, activeFilters]);

  if(!section || allContentLength === 0) {
    return null;
  }

  let displayLimit = section.display?.display_limit;
  let showAllLink = false;
  if(section.display.display_format === "grid") {
    showAllLink = allContentLength > parseInt(displayLimit || 1000);
  } else if(section.display.display_format === "carousel") {
    showAllLink = allContentLength > parseInt(displayLimit || 5);
  }

  if(
    displayLimit &&
    !["carousel", "banner"].includes(section.display.display_format) &&
    (section.display?.aspect_ratio && section.display.aspect_ratio !== "Mixed")
    && section.display?.display_limit_type === "rows"
  ) {
    // Limit to a certain number of rows - calculate items per row based on page width
    const columns = GridContentColumns({
      aspectRatio: section.display.aspect_ratio,
      pageWidth: rootStore.pageWidth,
      cardFormat: section.display.card_style,
      cardSize: section.display.card_size
    });

    displayLimit = columns * displayLimit;
  }

  const style = SectionBackgroundStyle(section);
  const hideTitle = section.display.hide_title && rootStore.pageWidth > 850;

  return (
    <div
      data-section-id={sectionId}
      style={style}
      className={[S(
        "section-container",
        `section-container--padding-${section.display.padding || "md"}`,
        `section-container--${section.display?.display_format || "grid"}`,
        `section-container--${section.display.justification || "left"}`,
        section.display.logo ? "section-container--logo" : "",
        section.display.full_bleed ? "section-container--full-bleed" : ""
      ), className].join(" ")}
    >
      {
        !section.display.logo ? null :
          <div
            className={
              S(
                "section__logo-container",
                section.display.logo_text ? "section__logo-container--with-text" : "",
                section.display.display_format === "grid" ? `section__logo-container--${section?.display?.logo_alignment || "top"}` : ""
              )
            }
          >
            <img src={section.display.logo.url} alt="Icon" className={S("section__logo")} />
            {
              !section.display.logo_text ? null :
                <div className={S("section__logo-text")}>{section.display.logo_text}</div>
            }
          </div>
      }
      <div
        ref={element => {
          if(isMediaPage || !element || navContext !== sectionId) {
            return;
          }

          // Remove context from url
          const url = new URL(location.href);
          url.searchParams.delete("ctx");
          history.replaceState(undefined, undefined, url);

          // Scroll twice, first for quick scroll, second in case the page wasn't fully rendered yet
          setTimeout(() => {
            // Scroll to section
            ScrollTo(-150, element);
          }, 50);

          setTimeout(() => {
            // Scroll to section
            ScrollTo(-150, element);
          }, 300);
        }}
        className={S(
          "section",
          `section--${section.display?.display_format || "grid"}`,
          `section--${section.display.justification || "left"}`,
          `section--${section.display.card_size || "medium"}`
        )}
      >
        {
          !showAllLink && !section.display.title || hideTitle ? null :
            <>
              <div className={S("section__title-container")}>
                {
                  !section.display.title ? null :
                    <h2 className={[S("section__title"), "_title"].join(" ")}>
                      {
                        !section.display.title_icon ? null :
                          <img src={section.display.title_icon.url} alt="Icon" className={S("section__title-icon")}/>
                      }
                      {section.display.title}
                    </h2>
                }
                {
                  !showAllLink ? null :
                    <Link
                      to={UrlJoin(MediaPropertyBasePath(match.params), "s", section.slug || sectionId)}
                      className={S("section__title-link")}
                    >
                      <div>
                        {rootStore.l10n.media_properties.sections.view_all}
                      </div>
                      <ImageIcon icon={RightArrow}/>
                    </Link>
                }
              </div>
              {
                !section.display.subtitle ? null :
                  <h2 className={S("section__subtitle")}>
                    {section.display.subtitle}
                  </h2>
              }
            </>
        }
        {
          !section.filters?.primary_filter || !section.filters?.show_primary_filter_in_page_view ? null :
            <Filters
              useAlternateIconFormat={section.filters?.show_alternate_icon_filter_in_page_view}
              filterSettings={section.filters}
              activeFilters={activeFilters}
              primaryOnly={!section.filters?.show_secondary_filter_in_page_view}
              SetActiveFilters={filters => setActiveFilters({...activeFilters, ...filters})}
              className={S("section__page-filter")}
            />
        }
        {
          !showAllLink || !section.display.hide_title || !hideTitle ? null :
            <Link
              to={UrlJoin(MediaPropertyBasePath(match.params), "s", section.slug || sectionId)}
              className={S("section__title-link", "section__title-link--bottom")}
            >
              <div>
                {rootStore.l10n.media_properties.sections.view_all}
              </div>
              <ImageIcon icon={RightArrow}/>
            </Link>
        }
        <SectionItems
          key={`section-items-${JSON.stringify(activeFilters || {})}`}
          section={section}
          displayLimit={displayLimit}
          activeFilters={activeFilters}
          groupBy={
            !section.filters?.show_group_by_in_page_view ? null :
              section.filters?.group_by
          }
        />
        {
          !section.display.show_app_links ? null :
            <AppLinks />
        }
      </div>
    </div>
  );
});

const MediaPropertySectionPage = observer(() => {
  const match = useRouteMatch();
  const history = useHistory();

  const [activeFilters, setActiveFilters] = useState({
    attributes: {},
    mediaType: undefined
  });

  const section = mediaPropertyStore.MediaPropertySection({...match.params});

  useEffect(() => {
    // Ensure ctx is set
    if(!match.params.sectionSlugOrId) { return; }

    const params = new URLSearchParams(window.location.query);
    params.set("ctx", match.params.sectionSlugOrId);
    history.replace(location.pathname + "?" + params.toString());
  }, []);

  if(!section) {
    return <Redirect to={rootStore.backPath} />;
  }

  let sectionPermissions = mediaPropertyStore.ResolvePermission({...match.params});

  return (
    <PageContainer className={S("page", "section-page")}>
      <PageBackground display={section.display} />
      <PageHeader
        display={{
          ...section.display,
          position: "center",
          logo: undefined
        }}
        fontSizes={{maxPx: 32, minPx: 42, maxPxMobile: 24, minPxMobile: 24}}
        className={S("section__page-header")}
      />
      <Filters
        centered
        filterSettings={section.filters || {}}
        activeFilters={activeFilters}
        SetActiveFilters={filters => setActiveFilters({...activeFilters, ...filters})}
        className={S("section__page-filter")}
      />
      <br />
      <LoginGate backPath={rootStore.backPath} Condition={() => !sectionPermissions.authorized}>
        <div
          className={S(
            "section",
            "section--page",
            "section--grid",
            `section--${section.display.justification || "left"}`,
            `section--${section.display.card_size || "medium"}`
          )}
        >
          <SectionItems
            section={section}
            displayFormat="grid"
            activeFilters={activeFilters}
            groupBy={section?.filters?.group_by}
          />
        </div>
      </LoginGate>
    </PageContainer>
  );
});

export default MediaPropertySectionPage;
