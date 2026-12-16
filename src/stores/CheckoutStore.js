import UrlJoin from "url-join";
import {parse as UUIDParse, v4 as UUID} from "uuid";
import {makeAutoObservable, flow, runInAction} from "mobx";
import Utils from "@eluvio/elv-client-js/src/Utils";
import {ethers} from "ethers";
import {rootStore} from "./index";
import {NFTInfo} from "@/utils/Utils";

const PUBLIC_KEYS = {
  stripe: {
    test: "pk_test_51HpRJ7E0yLQ1pYr6m8Di1EfiigEZUSIt3ruOmtXukoEe0goAs7ZMfNoYQO3ormdETjY6FqlkziErPYWVWGnKL5e800UYf7aGp6",
    production: "pk_live_51HpRJ7E0yLQ1pYr6v0HIvWK21VRXiP7sLrEqGJB35wg6Z0kJDorQxl45kc4QBCwkfEAP3A6JJhAg9lHDTOY3hdRx00kYwfA3Ff"
  }
};

class CheckoutStore {
  currency = "USD";
  preferredCurrency = "USD";
  exchangeRates = {
    USD: {
      rate: 1
    }
  };

  submittingOrder = false;

  stock = {};
  priceInfo = {};

  purchaseStatus = {};

  solanaSignatures = {};
  ethereumHashes = {};
  redeemableOfferStatus = {};
  redeemedOffers = {};

  get client() {
    return this.rootStore.client;
  }

  get walletClient() {
    return this.rootStore.walletClient;
  }

  constructor(rootStore) {
    this.rootStore = rootStore;
    this.Log = this.rootStore.Log;

    makeAutoObservable(this);

    runInAction(() => {
      this.solanaSignatures = rootStore.GetSessionStorageJSON("solana-signatures") || {};
      this.purchaseStatus = rootStore.GetLocalStorageJSON("purchase-status") || {};
    });
  }

  ConfirmationId(uuid) {
    if(uuid) {
      return UUID();
    } else {
      return Utils.B58(UUIDParse(UUID()));
    }
  }

  SetCurrency({currency, preferredCurrency}) {
    this.currency = currency || this.currency || "USD";
    this.preferredCurrency = preferredCurrency || this.preferredCurrency || "USD";
  }

  MarketplaceStock = flow(function * ({tenantId}) {
    try {
      const stock = yield this.walletClient.MarketplaceStock({tenantId});

      // Keep all retrieved stock across marketplaces
      let updatedStock = {
        ...this.stock
      };

      Object.keys((stock || {})).map(sku =>
        updatedStock[sku] = stock[sku]
      );

      this.stock = updatedStock;

      return this.stock;
    } catch(error) {
      this.rootStore.Log("Failed to retrieve marketplace stock", true);
      this.rootStore.Log(error, true);
    }
  });

  MarketplacePrices = flow(function * ({tenantId}) {
    if(this.priceInfo[tenantId]) { return; }

    try {
      const priceInfo = yield Utils.ResponseToJson(
        this.client.authClient.MakeAuthServiceRequest({
          path: UrlJoin("as", "checkout", "prices"),
          queryParams: {
            tenant: tenantId,
            email: this.rootStore.walletClient.UserInfo()?.email,
            country_code: this.rootStore.geo
          }
        })
      );

      this.SetCurrency({preferredCurrency: priceInfo.detected_currency || "USD"});

      // Keep all retrieved stock across marketplaces
      let updatedPrices = {
        ...this.priceInfo,
      };

      Object.keys((priceInfo.prices || {})).map(sku =>
        updatedPrices[sku] = priceInfo.prices[sku]
      );

      this.priceInfo = updatedPrices;

      return this.priceInfo;
    } catch(error) {
      this.rootStore.Log("Failed to retrieve marketplace prices", true);
      this.rootStore.Log(error, true);
    }
  });

  PurchaseInitiated({tenantId, confirmationId, marketplaceId, price, quantity=1, sku, successPath}) {
    this.purchaseStatus[confirmationId] = {
      status: "pending",
      confirmationId,
      tenantId,
      marketplaceId,
      price,
      quantity,
      sku,
      successPath
    };

    this.rootStore.SetLocalStorage("purchase-status", JSON.stringify(this.purchaseStatus));
  }

  async PurchaseComplete({confirmationId, success, successUrl, message}) {
    this.submittingOrder = false;

    this.purchaseStatus[confirmationId] = {
      ...this.purchaseStatus[confirmationId],
      status: "complete",
      success,
      successUrl,
      failed: !success,
      message
    };

    this.rootStore.SetLocalStorage("purchase-status", JSON.stringify(this.purchaseStatus));
  }

  AnalyticsEvent({marketplace, analytics, eventName}) {
    try {
      if(!analytics) {
        return;
      }

      if(analytics.google_conversion_id) {
        this.Log(`Registering Google Tag Manager ${eventName} event`, "warn");

        window.gtag(
          "event",
          "conversion", {
            "allow_custom_scripts": true,
            "send_to": `DC-3461539/${analytics.google_conversion_id}/${analytics.google_conversion_label}`
          }
        );
      }

      if(analytics.facebook_event_id) {
        const analyticsId = marketplace.analytics_ids[0]?.ids.find(id => id.type === "Facebook Pixel ID")?.id;

        if(analyticsId) {
          this.Log(`Registering Facebook Analytics ${eventName} event`, "warn");
          fbq("trackSingle", analyticsId, "InitiateCheckout", {content_id: analytics.facebook_event_id});
        }
      }

      if(analytics.twitter_event_id) {
        const analyticsId = marketplace.analytics_ids[0]?.ids.find(id => id.type === "Twitter Pixel ID")?.id;

        if(analyticsId) {
          this.Log(`Registering Twitter Analytics ${eventName} event`, "warn");
          twq("event", `tw-${analyticsId}-${analytics.twitter_event_id}`);
        }
      }
    } catch(error) {
      this.Log(error, true);
    }
  }

  LoadSubscriptions = flow(function * ({tenantId}) {
    let subscriptions = (yield Utils.ResponseToJson(
      this.client.authClient.MakeAuthServiceRequest({
        path: UrlJoin("as", "subs", "list"),
        method: "POST",
        body: {
          tenant: tenantId
        },
        headers: {
          Authorization: `Bearer ${this.rootStore.authToken}`
        }
      })
    ))?.subscriptions || [];

    return yield Promise.all(
      subscriptions.map(async subscription => ({
        ...subscription,
        item: NFTInfo({
          nft: (await this.rootStore.walletClient.UserItems({
            contractAddress: subscription.token_addr
          }))?.results?.[0]
        })
      }))
    );
  });

  UpdateSubscriptionPayment = flow(function * ({subscriptionId}) {
    const {redirect_url} = yield Utils.ResponseToJson(
      this.client.authClient.MakeAuthServiceRequest({
        path: UrlJoin("as", "subs", "portal", subscriptionId),
        method: "POST",
        body: {
          return_url: window.location.href
        },
        headers: {
          Authorization: `Bearer ${this.rootStore.authToken}`
        }
      })
    );

    window.location.href = redirect_url;
  });

  CancelSubscription = flow(function * ({subscriptionId}) {
    return yield Utils.ResponseToJson(
      this.client.authClient.MakeAuthServiceRequest({
        path: UrlJoin("as", "subs", "cancel", subscriptionId),
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${this.rootStore.authToken}`
        }
      })
    );
  });

  EbanxPurchaseStatus = flow(function * (paymentHash) {
    return yield Utils.ResponseToJson(
      this.client.authClient.MakeAuthServiceRequest({
        path: UrlJoin("as", "checkout", "ebanx", paymentHash),
      })
    );
  });

  OpenPack = flow(function * ({tenantId, contractAddress, tokenId}) {
    contractAddress = Utils.FormatAddress(contractAddress);
    const confirmationId = `${contractAddress}:${tokenId}`;

    try {
      // Save as purchase so tenant ID is preserved for status
      this.PurchaseInitiated({tenantId, confirmationId});

      let params = {
        op: "nft-open",
        tok_addr: contractAddress,
        tok_id: tokenId
      };

      if(this.rootStore.walletClient.UserInfo().walletName.toLowerCase() === "metamask") {
        // Must create signature for burn operation to pass to API

        let popup;
        if(this.rootStore.embedded) {
          // Create popup before calling async config method to avoid popup blocker
          popup = window.open("about:blank");
        }

        const config = yield this.walletClient.TenantConfiguration({contractAddress});

        const mintHelperAddress = config["mint-helper"];

        if(!mintHelperAddress) {
          throw Error(`Mint helper not defined in configuration for NFT ${contractAddress}`);
        }

        const nftAddressBytes = ethers.utils.arrayify(contractAddress);
        const mintAddressBytes = ethers.utils.arrayify(mintHelperAddress);
        const tokenIdBigInt = ethers.BigNumber.from(tokenId).toString();

        const hash = ethers.utils.keccak256(
          ethers.utils.solidityPack(
            ["bytes", "bytes", "uint256"],
            [nftAddressBytes, mintAddressBytes, tokenIdBigInt]
          )
        );

        params.sig_hex = yield this.rootStore.cryptoStore.SignMetamask(hash, this.rootStore.CurrentAddress(), popup);
      }

      yield this.client.authClient.MakeAuthServiceRequest({
        path: UrlJoin("as", "wlt", "act", tenantId),
        method: "POST",
        body: params,
        headers: {
          Authorization: `Bearer ${this.rootStore.authToken}`
        }
      });

      this.PurchaseComplete({confirmationId, success: true});
    } catch(error) {
      this.PurchaseComplete({confirmationId, success: false, message: error.message});
      throw error;
    }
  });

  RedeemCollection = flow(function * ({marketplace, collectionSKU, selectedNFTs}) {
    const confirmationId = this.ConfirmationId();
    const tenantId = marketplace?.tenant_id;

    try {
      // Save as purchase so tenant ID is preserved for status
      this.PurchaseInitiated({tenantId, confirmationId});

      let popup;
      if(this.rootStore.embedded && this.rootStore.walletClient.UserInfo().walletName.toLowerCase() === "metamask") {
        // Create popup before calling async config method to avoid popup blocker
        popup = window.open("about:blank");
      }

      const config = yield this.walletClient.TenantConfiguration({tenantId});

      const items = selectedNFTs.map(item => ({addr: item.contractAddress, id: item.tokenId}));

      const mintHelperAddress = Utils.FormatAddress(config["mint-helper"]);
      if(!mintHelperAddress) {
        throw Error(`Mint helper not defined in configuration for NFT ${contractAddress}`);
      }

      if(this.walletClient.UserInfo().walletName === "Metamask") {
        const itemHashes = items.map(({addr, id}) => {
          const nftAddressBytes = ethers.utils.arrayify(addr);
          const mintAddressBytes = ethers.utils.arrayify(mintHelperAddress);
          const tokenIdBigInt = ethers.BigNumber.from(id).toString();

          return ethers.utils.keccak256(
            ethers.utils.solidityPack(
              ["bytes", "bytes", "uint256"],
              [nftAddressBytes, mintAddressBytes, tokenIdBigInt]
            )
          );
        });

        const signedHashes = yield this.rootStore.cryptoStore.SignMetamask(itemHashes, this.rootStore.CurrentAddress(), popup);

        signedHashes.forEach((signedHash, index) => {
          items[index].sig_hex = signedHash;
        });
      }

      let params = {
        op: "nft-redeem",
        marketplace_hash: marketplace.versionHash,
        collection_sku: collectionSKU,
        items,
        from_addr: mintHelperAddress,
        client_reference_id: `${collectionSKU}:${confirmationId}`
      };

      yield this.client.authClient.MakeAuthServiceRequest({
        path: UrlJoin("as", "wlt", "act", tenantId),
        method: "POST",
        body: params,
        headers: {
          Authorization: `Bearer ${this.rootStore.authToken}`
        }
      });

      this.PurchaseComplete({confirmationId, success: true});

      return confirmationId;
    } catch(error) {
      this.PurchaseComplete({confirmationId, success: false, message: error.message});
      throw error;
    }
  });

  RedeemOffer = flow(function * ({tenantId, contractAddress, tokenId, offerId}) {
    const confirmationId = this.ConfirmationId();

    try {
      offerId = parseInt(offerId);
      this.PurchaseInitiated({tenantId, confirmationId});

      let popup;
      if(this.rootStore.embedded && this.rootStore.walletClient.UserInfo().walletName.toLowerCase() === "metamask") {
        // Create popup before calling async config method to avoid popup blocker
        popup = window.open("about:blank");
      }

      const config = yield this.walletClient.TenantConfiguration({tenantId});

      const mintHelperAddress = Utils.FormatAddress(config["mint-helper"]);
      if(!mintHelperAddress) {
        throw Error(`Mint helper not defined in configuration for NFT ${contractAddress}`);
      }

      let signedHash;
      if(this.walletClient.UserInfo().walletName === "Metamask") {
        const nftAddressBytes = ethers.utils.arrayify(contractAddress);
        const mintAddressBytes = ethers.utils.arrayify(mintHelperAddress);
        const tokenIdBigInt = ethers.BigNumber.from(tokenId).toString();

        const offerHash = ethers.utils.keccak256(
          ethers.utils.solidityPack(
            ["bytes", "bytes", "uint256", "uint8"],
            [nftAddressBytes, mintAddressBytes, tokenIdBigInt, offerId]
          )
        );

        signedHash = yield this.rootStore.cryptoStore.SignMetamask(offerHash, this.rootStore.CurrentAddress(), popup);
      }

      let params = {
        op: "nft-offer-redeem",
        client_reference_id: confirmationId,
        tok_addr: contractAddress,
        tok_id: tokenId,
        offer_id: offerId
      };

      if(signedHash){
        params.sig_hex = signedHash;
      }

      yield this.client.authClient.MakeAuthServiceRequest({
        path: UrlJoin("as", "wlt", "act", tenantId),
        method: "POST",
        body: params,
        headers: {
          Authorization: `Bearer ${this.rootStore.authToken}`
        }
      });

      this.redeemedOffers[`${contractAddress}-${tokenId}-${offerId}`] = true;

      this.RedeemableOfferStatus({tenantId, contractAddress, tokenId, offerId});

      let statusInterval;
      statusInterval = setInterval(() => {
        runInAction(async () => {
          const status = await this.RedeemableOfferStatus({tenantId, contractAddress, tokenId, offerId});

          if(status?.status === "complete" || status?.status === "failed") {
            clearInterval(statusInterval);

            this.rootStore.LoadNFTData({
              contractAddress,
              tokenId,
              force: true
            });
          }
        });
      }, 7500);

      return confirmationId;
    } catch(error) {
      this.PurchaseComplete({confirmationId, success: false, message: error.message});
      throw error;
    }
  });

  RedeemableOfferStatus = flow(function * ({tenantId, contractAddress, tokenId, offerId}) {
    offerId = offerId?.toString();

    const status = yield rootStore.RedeemableOfferStatus({
      tenantId: tenantId,
      contractAddress,
      tokenId,
      offerId
    });

    this.redeemableOfferStatus[`${contractAddress}-${tokenId}-${offerId}`] = status;

    return status;
  });

  SendGiftReminder = flow(function * ({giftId}) {
    return yield Utils.ResponseToJson(
      this.client.authClient.MakeAuthServiceRequest({
        method: "POST",
        path: UrlJoin("as", "wlt", "gifts", "remind", giftId),
        headers: {
          Authorization: `Bearer ${this.rootStore.authToken}`
        }
      })
    );
  });

  GiftClaimSubmit = flow(function * ({marketplaceId, sku, confirmationId, code}) {
    try {
      this.submittingOrder = true;

      const tenantId = this.rootStore.marketplaces[marketplaceId].tenant_id;

      this.PurchaseInitiated({confirmationId, tenantId, marketplaceId, sku});

      const response = yield this.rootStore.walletClient.ClaimGift({code});

      this.PurchaseComplete({confirmationId, success: true});

      return response;
    } catch(error) {
      this.rootStore.Log(error, true);

      this.PurchaseComplete({confirmationId, success: false, message: "Gift Claim Failed"});

      throw error;
    } finally {
      this.submittingOrder = false;
    }
  });

  ClaimSubmit = flow(function * ({marketplaceId, sku, email}) {
    try {
      this.submittingOrder = true;

      const tenantId = this.rootStore.marketplaces[marketplaceId].tenant_id;

      this.PurchaseInitiated({confirmationId: sku, tenantId, marketplaceId, sku});

      if(!email) {
        email = this.rootStore.walletClient.UserInfo()?.email;
      }

      yield this.rootStore.walletClient.ClaimItem({
        marketplaceParams: { marketplaceId },
        email,
        sku
      });

      this.PurchaseComplete({confirmationId: sku, success: true});

      return { confirmationId: sku };
    } catch(error) {
      this.rootStore.Log(error, true);

      this.PurchaseComplete({confirmationId: sku, success: false, message: "Claim Failed"});

      throw error;
    } finally {
      this.submittingOrder = false;
    }
  });

  ListingCheckoutSubmit = flow(function * ({
    provider="stripe",
    marketplaceId,
    listingId,
    tenantId,
    confirmationId,
    email,
    address,
    fromEmbed,
    flowId,
    additionalParameters={},
    successUrl,
    cancelUrl
  }) {
    if(this.submittingOrder) { return; }

    const requiresPopup = this.rootStore.embedded && !["wallet-balance", "linked-wallet-sol", "linked-wallet-eth"].includes(provider);
    confirmationId = confirmationId || (["linked-wallet-sol", "linked-wallet-eth"].includes(provider) ? this.ConfirmationId(true) : `T-${this.ConfirmationId()}`);

    try {
      this.submittingOrder = true;

      email = email || this.rootStore.walletClient.UserInfo().email;

      const successPath =
        marketplaceId ?
          UrlJoin("/marketplace", marketplaceId, "listings", listingId, "purchase", confirmationId, `?provider=${provider}`) :
          UrlJoin("/wallet", "listings", listingId, "purchase", confirmationId, `?provider=${provider}`);

      const cancelPath =
        marketplaceId ?
          UrlJoin("/marketplace", marketplaceId, "listings", listingId) :
          UrlJoin("/wallet", "listings", listingId);


      this.PurchaseInitiated({confirmationId, tenantId, marketplaceId, listingId, successPath});

      if(requiresPopup) {
        // Third party checkout doesn't work in iframe, open new window to initiate purchase
        yield this.rootStore.Flow({
          flow: "listing-purchase",
          includeAuth: true,
          parameters: {
            provider,
            tenantId,
            marketplaceId,
            listingId,
            confirmationId,
            email,
            additionalParameters,
            address: this.rootStore.CurrentAddress()
          },
          OnComplete: () => {
            this.PurchaseComplete({confirmationId, success: true});
          },
          OnCancel: () => {
            this.PurchaseComplete({confirmationId, success: false, message: "Purchase failed"});
          }
        });

        return { confirmationId };
      }

      try {
        // Ensure listing is still available
        yield this.rootStore.walletClient.Listing({listingId});
      // eslint-disable-next-line no-unused-vars
      } catch(error) {
        throw {
          status: 409,
          recoverable: false,
          uiMessage: this.rootStore.l10n.purchase.errors.listing_unavailable
        };
      }

      const checkoutId = `nft-marketplace:${confirmationId}`;

      let customSuccessUrl;
      // Append confirmation ID to custom success URL and convert to redirect flow url
      if(successUrl) {
        successUrl = new URL(successUrl);
        successUrl.searchParams.set("confirmationId", confirmationId);
        customSuccessUrl = successUrl.toString();
        successUrl = this.rootStore.FlowURL({flow: "redirect", parameters: {url: customSuccessUrl}});
      }

      // Convert custom success URL to redirect flow url
      if(cancelUrl) {
        cancelUrl = this.rootStore.FlowURL({flow: "redirect", parameters: {url: cancelUrl.toString()}});
      }

      if(fromEmbed) {
        successUrl = this.rootStore.FlowURL({flow: "respond", parameters: {flowId, response: {confirmationId, success: true}}});
        cancelUrl = this.rootStore.FlowURL({flow: "respond", parameters: {flowId, response: {confirmationId, success: false}, error: "User cancelled checkout"}});
      } else {
        successUrl = successUrl || this.rootStore.FlowURL({flow: "redirect", parameters: {to: successPath}});
        cancelUrl = cancelUrl || this.rootStore.FlowURL({flow: "redirect", parameters: {to: cancelPath}});
      }

      address = address || this.rootStore.CurrentAddress();
      if(email && !this.rootStore.AccountEmail(address)) {
        this.rootStore.SetAccountEmail(address, email);
      }

      let requestParams = {
        currency: "USD",
        email,
        client_reference_id: checkoutId,
        elv_addr: address,
        items: [{sku: listingId, quantity: 1}],
        success_url: successUrl,
        cancel_url: cancelUrl,
        ...(additionalParameters || {})
      };

      if(EluvioConfiguration["purchase-mode"]) {
        requestParams.mode = EluvioConfiguration["purchase-mode"];
      }

      yield this.CheckoutRedirect({
        provider,
        requestParams,
        confirmationId
      });

      this.PurchaseComplete({confirmationId, success: true, successPath});

      return { confirmationId, successPath, successUrl: customSuccessUrl };
    } catch(error) {
      this.rootStore.Log(error, true);

      this.PurchaseComplete({confirmationId, success: false, message: "Purchase failed"});

      if(typeof error.recoverable !== "undefined") {
        throw error;
      } else {
        throw {
          recoverable: true,
          uiMessage: error.uiMessage || this.rootStore.l10n.purchase.errors.failed
        };
      }
    } finally {
      this.submittingOrder = false;
    }
  });

  CheckoutSubmit = flow(function * ({
    mediaPropertySlugOrId,
    provider="stripe",
    tenantId,
    marketplaceId,
    sku,
    quantity=1,
    currency,
    price,
    confirmationId,
    email,
    address,
    discountCode,
    isGift,
    giftInfo,
    fromEmbed,
    flowId,
    additionalParameters={},
    successUrl,
    cancelUrl
  }) {
    if(this.submittingOrder) { return; }

    const requiresPopup = this.rootStore.embedded && !["wallet-balance", "linked-wallet-sol", "linked-wallet-eth"].includes(provider);
    confirmationId = confirmationId || `M-${this.ConfirmationId()}`;

    try {
      this.submittingOrder = true;
      email = email || this.rootStore.walletClient.UserInfo()?.email;

      const successPath = UrlJoin("/marketplace", marketplaceId, "store", sku, isGift ? "purchase-gift" : "purchase", confirmationId, `?provider=${provider}`);
      const cancelPath = UrlJoin("/marketplace", marketplaceId, "store", sku);

      let item = this.rootStore.marketplaces[marketplaceId]?.items?.find(item => item.sku === sku);
      this.PurchaseInitiated({confirmationId, tenantId, marketplaceId, sku, price, quantity, successPath});

      if(requiresPopup) {
        // Third party checkout doesn't work in iframe, open new window to initiate purchase
        yield this.rootStore.Flow({
          flow: "purchase",
          includeAuth: true,
          parameters: {
            provider,
            tenantId,
            marketplaceId,
            sku,
            quantity,
            confirmationId,
            discountCode,
            email,
            isGift,
            giftInfo,
            additionalParameters,
            address: this.rootStore.CurrentAddress()
          },
          OnComplete: () => {
            this.PurchaseComplete({confirmationId, success: true});
          },
          OnCancel: () => {
            this.PurchaseComplete({confirmationId, success: false, message: "Purchase failed"});
          }
        });

        return { confirmationId };
      }

      const stock = (yield this.MarketplaceStock({tenantId}) || {})[sku];
      if(stock && (stock.max - stock.minted) < quantity) {
        throw {
          recoverable: true,
          message: `Quantity ${quantity} exceeds stock ${stock.max - stock.minted} for ${sku}`,
          uiMessage: this.rootStore.l10n.purchase.errors.insufficient_stock
        };
      }

      const checkoutId = `${marketplaceId}:${confirmationId}`;

      let customSuccessUrl;
      // Append confirmation ID to custom success URL and convert to redirect flow url
      if(successUrl) {
        successUrl = new URL(successUrl);
        successUrl.searchParams.set("confirmationId", confirmationId);
        customSuccessUrl = successUrl.toString();
        successUrl = this.rootStore.FlowURL({flow: "redirect", parameters: {url: customSuccessUrl}});
      }

      // Convert custom success URL to redirect flow url
      if(cancelUrl) {
        cancelUrl = this.rootStore.FlowURL({flow: "redirect", parameters: {url: cancelUrl.toString()}});
      }

      if(fromEmbed) {
        successUrl = this.rootStore.FlowURL({flow: "respond", parameters: {flowId, response: {confirmationId, success: true}}});
        cancelUrl = this.rootStore.FlowURL({flow: "respond", parameters: {flowId, response: {confirmationId, success: false}, error: "User cancelled checkout"}});
      } else {
        successUrl = successUrl || this.rootStore.FlowURL({flow: "redirect", parameters: {to: successPath}});
        cancelUrl = cancelUrl || this.rootStore.FlowURL({flow: "redirect", parameters: {to: cancelPath}});
      }

      address = address || this.rootStore.CurrentAddress();
      if(email && !this.rootStore.AccountEmail(address)) {
        this.rootStore.SetAccountEmail(address, email);
      }

      if(!address && !isGift) {
        throw Error("Unable to determine address for current user");
      }

      let requestParams = {
        currency: currency || this.currency,
        email,
        client_reference_id: checkoutId,
        elv_addr: address || (isGift && this.client.utils.nullAddress),
        items: [{sku, quantity}],
        success_url: successUrl,
        cancel_url: cancelUrl,
        discount_code: discountCode,
        ...(additionalParameters || {})
      };

      if(this.rootStore.geo) {
        requestParams.country_code = this.rootStore.geo;
      }

      if(isGift) {
        let redemptionUrl = new URL(
          this.rootStore.FlowURL({
            flow: "gift",
            parameters: {
              to: UrlJoin("/marketplace", marketplaceId, "store", sku, "gift", confirmationId),
            }
          })
        );

        redemptionUrl.searchParams.delete("origin");

        // Provide link to redemption within live
        if(rootStore.liveAppUrl) {
          const redemptionPath = redemptionUrl.pathname;
          redemptionUrl = new URL(rootStore.liveAppUrl);
          redemptionUrl.pathname = UrlJoin(redemptionUrl.pathname, "wallet", redemptionPath);
        }

        requestParams.gift_info = {
          sender_name: giftInfo.gifterName,
          recipient_name: giftInfo.recipientName,
          recipient_email: giftInfo.recipientEmail,
          recipient_addr: giftInfo.recipientAddress,
          message: giftInfo.message,
          wallet_claim_page_url_prefix: redemptionUrl
        };
      }

      if(EluvioConfiguration["purchase-mode"]) {
        requestParams.mode = EluvioConfiguration["purchase-mode"];
      }

      yield this.CheckoutRedirect({
        provider,
        requestParams,
        confirmationId,
        BeforeRedirect: async () => {
          this.rootStore.mediaPropertyStore.AnalyticsEvent({
            mediaPropertySlugOrId,
            eventType: "begin_checkout",
            params: {
              transaction_id: checkoutId,
              currency: currency || this.currency,
              value: price,
              coupon: discountCode,
              items: [{
                item_id: item.sku,
                item_name: item.name,
                price: item.price?.[currency || this.currency],
                quantity: 1
              }]
            }
          });

          await new Promise(resolve => setTimeout(resolve, 2000));
        }
      });

      this.PurchaseComplete({confirmationId, success: true, successPath, successUrl: customSuccessUrl});

      return { confirmationId, successPath };
    } catch(error) {
      this.rootStore.Log(error, true);

      if([403, 409].includes(error.status)) {
        this.PurchaseComplete({confirmationId, success: false, message: error.message});

        throw {
          recoverable: false,
          uiMessage: error.uiMessage || this.rootStore.l10n.purchase.errors.out_of_stock
        };
      } else {
        this.PurchaseComplete({confirmationId, success: false, message: error.message});
        throw {
          recoverable: !!error?.recoverable,
          uiMessage: error?.uiMessage || this.rootStore.l10n.purchase.errors.failed
        };
      }
    } finally {
      this.submittingOrder = false;
    }
  });

  CheckoutRedirect = flow(function * ({provider, requestParams, confirmationId, BeforeRedirect}) {
    switch(provider) {
      case "stripe":
        const sessionId = (yield this.client.utils.ResponseToJson(
          this.client.authClient.MakeAuthServiceRequest({
            method: "POST",
            path: UrlJoin("as", "checkout", "stripe"),
            body: requestParams,
            headers: {
              Authorization: `Bearer ${this.rootStore.authToken}`
            }
          })
        )).session_id;

        const stripeKey = EluvioConfiguration["purchase-mode"] && EluvioConfiguration["purchase-mode"] !== "production" ?
          PUBLIC_KEYS.stripe.test :
          PUBLIC_KEYS.stripe.production;

        // Redirect to stripe
        const {loadStripe} = yield import("@stripe/stripe-js/pure");
        const stripe = yield loadStripe(stripeKey);

        yield BeforeRedirect && BeforeRedirect();

        yield stripe.redirectToCheckout({sessionId});

        break;

      case "ebanx":
        const redirectUrl = (yield this.client.utils.ResponseToJson(
          this.client.authClient.MakeAuthServiceRequest({
            method: "POST",
            path: UrlJoin("as", "checkout", "ebanx"),
            body: {
              ...requestParams,
              name: ""
            },
            headers: {
              Authorization: `Bearer ${this.rootStore.authToken}`
            }
          })
        )).redirect_url;

        yield BeforeRedirect && BeforeRedirect();

        window.location.href = UrlJoin(redirectUrl);

        yield new Promise(resolve => setTimeout(resolve, 5000));

        break;

      case "coinbase":
        const chargeCode = (yield this.client.utils.ResponseToJson(
          this.client.authClient.MakeAuthServiceRequest({
            method: "POST",
            path: UrlJoin("as", "checkout", "coinbase"),
            body: requestParams,
            headers: {
              Authorization: `Bearer ${this.rootStore.authToken}`
            }
          })
        )).charge_code;

        yield BeforeRedirect && BeforeRedirect();

        window.location.href = UrlJoin("https://commerce.coinbase.com/charges", chargeCode);

        break;

      case "linked-wallet-sol":
        if(!this.rootStore.embedded) {
          yield this.rootStore.cryptoStore.PhantomBalance();
        }

        if(!(this.rootStore.cryptoStore.phantomBalance > 0)) {
          throw {
            recoverable: false,
            uiMessage: this.rootStore.l10n.purchase.errors.solana_insufficient_funds
          };
        }

        const solanaCheckoutResponse = (yield this.client.utils.ResponseToJson(
          this.client.authClient.MakeAuthServiceRequest({
            method: "POST",
            path: UrlJoin("as", "checkout", "solana"),
            body: requestParams,
            headers: {
              Authorization: `Bearer ${this.rootStore.authToken}`
            }
          })
        ));

        const signature = yield this.rootStore.cryptoStore.PurchasePhantom(solanaCheckoutResponse.params[0]);

        this.solanaSignatures[confirmationId] = signature;

        this.rootStore.SetSessionStorage("solana-signatures", JSON.stringify(this.solanaSignatures));

        this.rootStore.Log("Purchase transaction signature: " + signature);

        yield BeforeRedirect && BeforeRedirect();

        break;

      case "linked-wallet-eth":
        if(!this.rootStore.embedded) {
          yield this.rootStore.cryptoStore.MetamaskBalance();
        }

        if(!(this.rootStore.cryptoStore.metamaskBalance > 0)) {
          throw {
            recoverable: false,
            uiMessage: this.rootStore.l10n.purchase.errors.ethereum_insufficient_funds
          };
        }

        const ethereumCheckoutResponse = (yield this.client.utils.ResponseToJson(
          this.client.authClient.MakeAuthServiceRequest({
            method: "POST",
            path: UrlJoin("as", "checkout", "eth"),
            body: requestParams,
            headers: {
              Authorization: `Bearer ${this.rootStore.authToken}`
            }
          })
        ));

        const hash = yield this.rootStore.cryptoStore.PurchaseMetamask(ethereumCheckoutResponse.params[0]);

        this.rootStore.Log("Purchase transaction hash: " + hash);

        this.ethereumHashes[confirmationId] = hash;

        yield BeforeRedirect && BeforeRedirect();

        break;

      case "wallet-balance":
        yield this.client.authClient.MakeAuthServiceRequest({
          method: "POST",
          path: UrlJoin("as", "wlt", "mkt", "bal", "pay"),
          body: requestParams,
          headers: {
            Authorization: `Bearer ${this.rootStore.authToken}`
          }
        });

        yield BeforeRedirect && BeforeRedirect();

        setTimeout(() => this.rootStore.GetWalletBalance(), 1000);

        break;

      default:
        throw Error("Unknown payment provider: " + provider);
    }
  });

  BalanceCheckoutSubmit = flow(function * ({provider, amount, email, marketplaceId, confirmationId, fromEmbed, flowId}) {
    confirmationId = confirmationId || `B-${this.ConfirmationId()}`;

    const successPath =
      marketplaceId ?
        UrlJoin("/marketplace", marketplaceId, "profile", "deposit", confirmationId) :
        UrlJoin("/wallet", "profile", "deposit", confirmationId);

    const cancelPath =
      marketplaceId ?
        UrlJoin("/marketplace", marketplaceId, "profile") :
        UrlJoin("/wallet", "profile");

    let successUrl, cancelUrl;
    if(fromEmbed) {
      successUrl = this.rootStore.FlowURL({flow: "respond", parameters: {flowId, response: {confirmationId, success: true}}});
      cancelUrl = this.rootStore.FlowURL({flow: "respond", parameters: {flowId, response: {confirmationId, success: false}, error: "User cancelled checkout"}});
    } else {
      successUrl = this.rootStore.FlowURL({flow: "redirect", parameters: {to: successPath}});
      cancelUrl = this.rootStore.FlowURL({flow: "redirect", parameters: {to: cancelPath}});
    }

    this.PurchaseInitiated({confirmationId, marketplaceId, price: amount, successPath});

    if(this.rootStore.embedded) {
      // Third party checkout doesn't work in iframe, open new window to initiate purchase
      yield this.rootStore.Flow({
        flow: "balance-purchase",
        includeAuth: true,
        parameters: {
          provider,
          marketplaceId,
          confirmationId,
          email,
          amount
        },
        OnComplete: () => {
          this.PurchaseComplete({confirmationId, success: true});
        },
        OnCancel: () => {
          this.PurchaseComplete({confirmationId, success: false, message: "Purchase failed"});
        }
      });

      return { confirmationId };
    }

    let requestParams = {
      currency: "USD",
      elv_addr: this.rootStore.CurrentAddress(),
      email: email || this.rootStore.walletClient.UserInfo()?.email,
      client_reference_id: confirmationId,
      amount,
      success_url: successUrl,
      cancel_url: cancelUrl
    };

    if(EluvioConfiguration["purchase-mode"]) {
      requestParams.mode = EluvioConfiguration["purchase-mode"];
    }

    const response = (yield this.client.utils.ResponseToJson(
      this.client.authClient.MakeAuthServiceRequest({
        method: "POST",
        path: UrlJoin("as", "wlt", "bal", "checkout", "coinbase"),
        body: requestParams,
        headers: {
          Authorization: `Bearer ${this.rootStore.authToken}`
        }
      })
    ));

    window.location.href = UrlJoin("https://commerce.coinbase.com/charges", response.charge_code);
  });

  DepositStatus = flow(function * ({confirmationId}) {
    return (yield this.client.utils.ResponseToJson(
      this.client.authClient.MakeAuthServiceRequest({
        method: "GET",
        path: UrlJoin("as", "wlt", "bal", "checkout", "coinbase"),
        queryParams: {
          client_reference_id: confirmationId
        },
        headers: {
          Authorization: `Bearer ${this.rootStore.authToken}`
        }
      })
    ));
  });
}

export default CheckoutStore;
