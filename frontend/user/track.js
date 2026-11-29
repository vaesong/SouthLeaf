const user = require("../api/user.js");

const enter = (page) => {
  const app = getApp();
  const options = page.options || {};
  if (options.sls) app.globalData.arrivalShareId = String(options.sls);
  const inflight =
    typeof app.sessionReady === "function"
      ? app.sessionReady()
      : Promise.resolve();
  return inflight
    .then(() => {
      if (typeof user.token !== "function" || !user.token()) return null;
      return user.recordVisit(page.route, options).catch(() => null);
    })
    .catch(() => null);
};

const share = (page, message, contentId) => {
  const base = Object.assign({}, message);
  const app = getApp();
  const attempt =
    typeof app.ensureUser === "function" ? app.ensureUser() : user.ensure();
  return attempt
    .then(() =>
      user.createShare(
        page.route,
        contentId || "",
        app.globalData.arrivalShareId || "",
      ),
    )
    .then((id) => {
      const path = base.path || "";
      const join = path.indexOf("?") >= 0 ? "&" : "?";
      return Object.assign({}, base, {
        path: `${path}${join}sls=${encodeURIComponent(id)}`,
      });
    })
    .catch(() => base);
};

module.exports = { enter, share };
