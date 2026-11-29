import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const text = (file) => fs.readFileSync(new URL(file, root), "utf8");

function loadTrack(userApi, app) {
  const sandbox = {
    module: { exports: {} },
    exports: {},
    require(id) {
      if (id === "../api/user.js") return userApi;
      throw new Error("unexpected require " + id);
    },
    getApp: () => app,
  };
  vm.runInContext(text("user/track.js"), vm.createContext(sandbox), {
    filename: "user/track.js",
  });
  return sandbox.module.exports;
}

test("opening the mini program does not install a login gate", () => {
  const pages = JSON.parse(text("app.json")).pages;
  assert.equal(pages.includes("pages/gate/gate"), false);
  assert.equal(fs.existsSync(new URL("pages/gate/gate.js", root)), false);
  assert.doesNotMatch(text("app.js"), /reLaunch/);
  assert.match(
    text("app.js"),
    /onShow\(\) \{\s*this\.ensureUser\(\)\.catch\(\(\) => \{\}\);/,
  );
  for (const route of [
    "pages/index/index",
    "pages/works/works",
    "pages/works/workdetail",
    "pages/package/package",
    "pages/package/pkgdetail",
    "pages/about/about",
    "pages/booking/booking",
    "pages/booking/requestdetail",
  ]) {
    assert.doesNotMatch(text(route + ".js"), /enter\(this\)\.then/);
  }
});

test("a page visit is recorded only after a session exists", async () => {
  const visits = [];
  const userApi = {
    token: () => "",
    recordVisit: async (route) => {
      visits.push(route);
    },
    createShare: async () => "card-1",
  };
  let flight = Promise.resolve();
  const app = {
    globalData: { arrivalShareId: "" },
    sessionReady: () => flight,
    ensureUser: () => flight,
  };
  const track = loadTrack(userApi, app);
  const page = {
    route: "pages/index/index",
    options: { sls: "from-friend" },
  };
  await track.enter(page);
  assert.deepEqual(visits, []);
  assert.equal(app.globalData.arrivalShareId, "from-friend");
  userApi.token = () => "session-token";
  await track.enter(page);
  assert.deepEqual(visits, ["pages/index/index"]);
});

test("a failed silent login still shares the original path", async () => {
  const userApi = {
    token: () => "",
    recordVisit: async () => {
      throw new Error("should not record");
    },
    createShare: async () => {
      throw new Error("should not mint a card");
    },
  };
  const app = {
    globalData: { arrivalShareId: "" },
    sessionReady: () => Promise.resolve(),
    ensureUser: () => Promise.reject(new Error("登录没有完成")),
  };
  const track = loadTrack(userApi, app);
  const shared = await track.share(
    { route: "pages/works/workdetail", options: {} },
    { title: "作品", path: "/pages/works/workdetail?workId=1" },
    "1",
  );
  assert.equal(shared.path, "/pages/works/workdetail?workId=1");
  assert.equal(shared.title, "作品");
});

test("a successful silent login adds the share card to the path", async () => {
  const userApi = {
    token: () => "session-token",
    createShare: async () => "card-9",
  };
  const app = {
    globalData: { arrivalShareId: "parent-1" },
    ensureUser: async () => {},
  };
  const parents = [];
  userApi.createShare = async (route, contentId, parent) => {
    parents.push({ route, contentId, parent });
    return "card-9";
  };
  const track = loadTrack(userApi, app);
  const shared = await track.share(
    { route: "pages/works/workdetail", options: {} },
    { title: "作品", path: "/pages/works/workdetail?workId=1" },
    "1",
  );
  assert.deepEqual(parents, [
    {
      route: "pages/works/workdetail",
      contentId: "1",
      parent: "parent-1",
    },
  ]);
  assert.equal(shared.path, "/pages/works/workdetail?workId=1&sls=card-9");
});
