import crypto from "node:crypto";
import analyticsModel from "../backend/models/analytics.js";
import { ObjectId } from "mongodb";
import bundleModel from "../backend/models/bundleSchema.js";
import shopInfoModel from "../backend/models/shopInfoSchema.js";
import customizationModel from "../backend/models/customizationSchema.js";
import pageDataModel from "../backend/models/pageData.js";
import settingModel from "../backend/models/settings.js";
import translationModel from "../backend/models/translationSchema.js";
import planModel from "../backend/models/plan.js";
import shopify from "../shopify.js";

export async function verifyWebhooks(req, res) {
  try {
    console.log("verify webhooks",res.locals);
    const topic = req.headers["x-shopify-topic"];
    let shop = req.headers["x-shopify-shop-domain"];
    let hmac_header = req.headers["x-shopify-hmac-sha256"];
    const secretKey = process.env.SHOPIFY_API_SECRET;
    console.log("topic and shpop:-",topic,shop)
    const session = await shopify.config.sessionStorage.findSessionsByShop(shop)

    switch (topic) {
      case "products/update":
        try {
          const calculated_hmac = crypto
            .createHmac("sha256", secretKey)
            .update(req.body)
            .digest("base64");
          if (calculated_hmac == hmac_header) {
            const responseWebhook = JSON.parse(req.body);
            let id = "gid://shopify/Product/" + responseWebhook.id;
            let productArr = responseWebhook.variants;

            const filter = {
              shop: shop,
              type: { $in: ["productBundle", "volumeBundle","productMixMatch"] },
              "bundleDetail.products.id": id,
            };

            const newData = {
              "bundleDetail.products.$.title": responseWebhook.title,
              "bundleDetail.products.$.descriptionHtml":
                responseWebhook.body_html,
              "bundleDetail.products.$.vendor": responseWebhook.vendor,
              "bundleDetail.products.$.handle": responseWebhook.handle,
              "bundleDetail.products.$.images.0.originalSrc":
                responseWebhook.images[0].src,
              "bundleDetail.products.$.status": responseWebhook.status,
            };

            const bulkOps = [];

            // Update the main data
            const dataUpdateOp = {
              updateOne: {
                filter: filter,
                update: { $set: newData },
              },
            };
            bulkOps.push(dataUpdateOp);

            productArr.forEach((apiVariant) => {
              const variantId = "gid://shopify/ProductVariant/" + apiVariant.id; // Replace 'variantId' with the field name containing the variant ID in the API response.
              let variantImg = null;
              responseWebhook?.images?.map((img) => {
                if (img.id == apiVariant.image_id) {
                  variantImg = img.src;
                }
              });

              const variantData = {
                id: variantId,
                title: apiVariant.title,
                price: apiVariant.price,
                inventoryQuantity: apiVariant.inventory_quantity,
                image: {
                  originalSrc: variantImg,
                },
                // Add more variant fields and their new values here...
              };

              const variantUpdateOp = {
                updateMany: {
                  filter: {
                    ...filter,
                    "bundleDetail.products.variants.id": variantId,
                  },
                  update: {
                    $set: {
                      "bundleDetail.products.$[product].variants.$[variant]":
                        variantData,
                    },
                  },
                  arrayFilters: [
                    { "product.id": id },
                    { "variant.id": variantId },
                  ],
                },
              };
              bulkOps.push(variantUpdateOp);
            });
            // Perform the bulkWrite operation
            await bundleModel.bulkWrite(bulkOps);

            res.status(200).send("success");
          } else {
            res.status(401).send("Unauthorized access");
          }
        } catch (err) {
          res.status(200).send("success");
        }
        break;
      case "products/delete":
        try {
          const calculated_hmac = crypto
            .createHmac("sha256", secretKey)
            .update(req.body)
            .digest("base64");
          if (calculated_hmac == hmac_header) {
            const responseWebhook = JSON.parse(req.body);

            let id = "gid://shopify/Product/" + responseWebhook.id;

            await bundleModel.updateMany(
              {
                shop: shop,
                type: { $in: ["productBundle", "volumeBundle","productMixMatch"] },
                "bundleDetail.products.id": id,
              },
              {
                $pull: {
                  "bundleDetail.products": {
                    id: id,
                  },
                },
              }
            );

            res.status(200).send("success");
          } else {
            res.status(401).send("Unauthorized access");
          }
        } catch (error) {
          res.status(200).send("success");

        }
        break;
      case "orders/create":
        try {
          console.log("create orders works------");
          const calculated_hmac = crypto
          .createHmac("sha256", secretKey)
          .update(req.body)
          .digest("base64");
          if (calculated_hmac == hmac_header) {
            const bodyData = JSON.parse(req.body);
            const bundleId = bodyData?.note_attributes?.filter(
              (name) => name.name == "SD_BUNDLE_ID"
            );
            console.log("order create",bundleId[0].value)
            if (bundleId[0].value !== "") {
              let price = parseInt(bodyData.current_total_price);
              const filter = {
                bundleId: ObjectId.createFromHexString(bundleId[0].value),
              };
              console.log("updateupdateupdate........",filter)
              const update = {
                $inc: {
                  bundleSold: 1,
                  bundleSalesValue: price,
                },
              };
              await analyticsModel.findOneAndUpdate(filter, update);
              res.status(200).send("success");
            } else {
              res.status(200).send("success");
            }
          } else {
            res.status(401).send("Unauthorized access");
          }
        } catch (err) {
          res.status(200).send("success");
        }

        break;
      case "collections/delete":
        try {
          const calculated_hmac = crypto
            .createHmac("sha256", secretKey)
            .update(req.body)
            .digest("base64");
          if (calculated_hmac == hmac_header) {
            const responseWebhook = JSON.parse(req.body);
            console.log(responseWebhook);
            let id = "gid://shopify/Collection/" + responseWebhook.id;

            await bundleModel.updateMany(
              {
                shop: shop,
                type: { $in: ["collectionMixMatch", "volumeBundle"] },
                "bundleDetail.products.id": id,
              },
              {
                $pull: {
                  "bundleDetail.products": {
                    id: id,
                  },
                },
              }
            );

            res.status(200).send("success");
          } else {
            res.status(401).send("Unauthorized access");
          }
        } catch (error) {
          res.status(200).send("success");

        }
        break;
      case "collections/update":
        try {
          const calculated_hmac = crypto
            .createHmac("sha256", secretKey)
            .update(req.body)
            .digest("base64");
          if (calculated_hmac == hmac_header) {
            const responseWebhook = JSON.parse(req.body);

            let id = "gid://shopify/Collection/" + responseWebhook.id;
            await bundleModel.updateMany(
              {
                shop: shop,
                type: "collectionMixMatch",
                type: { $in: ["collectionMixMatch", "volumeBundle"] },
                "bundleDetail.products.id": id,
              },
              {
                $set: {
                  "bundleDetail.products.$.id": id,
                  "bundleDetail.products.$.title": responseWebhook.title,
                  "bundleDetail.products.$.handle": responseWebhook.handle,
                  "bundleDetail.products.$.image.originalSrc":
                    responseWebhook?.image?.src == undefined
                      ? ""
                      : responseWebhook.image.src,
                },
              }
            );

            res.status(200).send("success");
          } else {
            res.status(401).send("Unauthorized access");
          }
        } catch (error) {
          res.status(200).send("success");

        }
        break;
      case "shop/redact":
        try {
          const calculated_hmac = crypto
            .createHmac("sha256", secretKey)
            .update(req.body)
            .digest("base64");
          if (calculated_hmac == hmac_header) {
            const deletionPromises = [];
            deletionPromises.push(bundleModel.deleteMany({ shop: shop }));
            deletionPromises.push(customizationModel.deleteOne({ shop: shop }));
            deletionPromises.push(analyticsModel.deleteMany({ shop: shop }));
            deletionPromises.push(pageDataModel.deleteOne({ shop: shop }));
            deletionPromises.push(settingModel.deleteOne({ shop: shop }));
            deletionPromises.push(translationModel.deleteOne({ shop: shop }));

            await Promise.all(deletionPromises);

            res.status(200).send("success");
          } else {
            res.status(401).send("Unauthorized access");
          }
        } catch (error) {
          res.status(200).send("success");

        }
        break;
      case "app/uninstalled":
        try {
          const calculated_hmac = crypto
            .createHmac("sha256", secretKey)
            .update(req.body)
            .digest("base64");
          if (calculated_hmac == hmac_header) {
            await shopInfoModel.deleteOne({ shop: shop });
            await planModel.deleteOne({ shop: shop });
            await shopify.config.sessionStorage.deleteSession(session[0].id);
            console.log(`Session cleared for shop: ${shop}`);

            res.status(200).send("success");
          } else {
            res.status(401).send("Unauthorized access");
          }
        } catch (error) {
          res.status(200).send("success");

        }
        break;
      case "customers/data_request":
        try {
          const calculated_hmac = crypto
            .createHmac("sha256", secretKey)
            .update(req.body)
            .digest("base64");
          if (calculated_hmac == hmac_header) {
            res.status(200).send("Currently, we are not using customer data");
          } else {
            res.status(401).send("Unauthorized access");
          }
        } catch (error) {
          res.status(200).send("success");

        }
        break;
      case "customers/redact":
        try {
          const calculated_hmac = crypto
            .createHmac("sha256", secretKey)
            .update(req.body)
            .digest("base64");
          if (calculated_hmac == hmac_header) {
            res.status(200).send("Currently, we are not using customer data");
          } else {
            res.status(401).send("Unauthorized access");
          }
        } catch (error) {
          res.status(200).send("success");

        }
        break;
      default:
        break;
    }
  } catch (err) {
    res.status(200).send("success");

  }
  res.end();
}
