import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
const root = new URL("../", import.meta.url);
const require = createRequire(import.meta.url);
const app = {
  runtime: { apiOrigin: "http://demo.test", release: false },
  globalData: {},
};
const storage = new Map();
let navigations = [];
let modals = [];
const wx = {
  getStorageSync: (key) => (storage.has(key) ? storage.get(key) : ""),
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: (key) => storage.delete(key),
  stopPullDownRefresh() {},
  showToast() {},
  showModal: (options) => modals.push(options),
  navigateTo: (options) => navigations.push(options.url),
  navigateBack() {},
  switchTab: (options) => navigations.push(options.url),
  login: (options) => options.success({ code: "test-booking-code" }),
  request: (options) => {
    wx.requests.push(options);
    options.success({
      statusCode: 200,
      data: {
        requestId: "req_1",
        code: "OK",
        message: "",
        data: { items: [] },
        meta: {
          serverTime: "2026-10-25T00:00:00Z",
          contentVersion: "booking-1.0",
          nextCursor: null,
          dataMode: "demo",
        },
      },
    });
  },
  requests: [],
};
globalThis.wx = wx;
globalThis.getApp = () => app;

function page(route, ports = {}) {
  const file = new URL("pages/" + route + ".js", root);
  let definition;
  const context = vm.createContext({
    Page: (value) => {
      definition = value;
    },
    wx,
    getApp: () => app,
    require(id) {
      if (id === "../../api/user.js") return ports;
      return createRequire(file)(id);
    },
  });
  new vm.Script(fs.readFileSync(file, "utf8"), {
    filename: file.pathname,
  }).runInContext(context);
  return {
    ...definition,
    data: JSON.parse(JSON.stringify(definition.data)),
    _generation: 0,
    _unloaded: false,
    setData(patch) {
      Object.assign(this.data, patch);
    },
  };
}

const slot = {
  slotId: "11111111-2222-4333-8444-555555555555",
  startAt: "2026-10-26T01:00:00Z",
  endAt: "2026-10-26T02:30:00Z",
  localDate: "2026-10-26",
  localStart: "10:00",
  localEnd: "11:30",
  zoneLabel: "+09:00",
};
const ok = (data) => ({
  data,
  meta: {
    serverTime: "2026-10-25T00:00:00Z",
    contentVersion: "booking-1.0",
    nextCursor: null,
    dataMode: "demo",
  },
  requestId: "req_1",
});
const person = (extra = {}) => ({
  displayName: "南北",
  displayLabel: "南北",
  hasAvatar: true,
  shortId: "3F2A19",
  ...extra,
});
const pending = {
  reservationId: "66666666-7777-4888-8999-000000000001",
  status: "PENDING_CONFIRMATION",
  displayStatus: "PENDING_CONFIRMATION",
  createdAt: "2026-10-25T00:00:00Z",
  expiresAt: "2026-10-27T00:00:00Z",
  packageVersionRef: "pkgv-synthetic-1",
  requestedSlot: slot,
  order: null,
};
const confirmed = {
  ...pending,
  reservationId: "66666666-7777-4888-8999-000000000002",
  status: "CONFIRMED",
  displayStatus: "CONFIRMED",
  order: {
    orderId: "order-1",
    packageDisplayName: "虚构演示套餐",
    currency: "JPY",
    amountMinorUnits: 12345,
    amountLabel: "JP¥12,345",
    slotLabel: "2026-10-26 10:00-11:30",
    capturedAt: "2026-10-26T00:00:00Z",
    settlementNotice: "本阶段不收款，金额仅作记录；到店前请与工作室确认。",
  },
};

const ready = (items, profile = person()) => ({
  profile: async () => ({ data: profile }),
  reservations: async () => ok({ items }),
  saveProfile: async (patch) => ({
    ...profile,
    displayName: patch.displayName || profile.displayName,
    displayLabel: patch.displayName || profile.displayLabel,
    hasAvatar: Boolean(patch.avatarPath) || profile.hasAvatar,
  }),
});

test("我的页面列出本人预约，并复用统一的标签与金额口径", async () => {
  const host = page("mine/mine", ready([pending, confirmed]));
  await host.load();
  assert.equal(host.data.status, "success");
  assert.equal(host.data.identityLabel, "南北");
  assert.equal(host.data.cards.length, 2);
  assert.equal(host.data.cards[0].statusLabel, "待确认");
  assert.equal(host.data.cards[1].statusLabel, "已确认");
  assert.equal(host.data.cards[1].order.amountLabel, "JP¥12,345");
  assert.equal(host.data.orderCount, 1);
});

test("阶段二没有支付入口", async () => {
  const host = page("mine/mine", ready([pending, confirmed]));
  await host.load();
  const [pendingCard, confirmedCard] = host.data.cards;
  assert.equal(pendingCard.payAction.visible, false);
  assert.equal(confirmedCard.payAction.visible, false);
  assert.equal(confirmedCard.payAction.enabled, false);
  assert.equal(
    fs
      .readFileSync(new URL("../pages/mine/mine.wxml", import.meta.url), "utf8")
      .includes("pay-button"),
    false,
  );
});

test("没有订单的申请不提供支付动作", async () => {
  const host = page("mine/mine", ready([pending]));
  await host.load();
  assert.equal(host.data.cards[0].payAction.visible, false);
  assert.equal(modals.length, 0);
});

test("资料读失败时停在可恢复的错误态，不弹出卡片", async () => {
  const host = page("mine/mine", {
    profile: async () => {
      throw Object.assign(new Error("请重新进入小程序"), {
        code: "USER_SESSION_REQUIRED",
      });
    },
    reservations: async () => ok({ items: [] }),
  });
  await host.load();
  assert.equal(host.data.status, "error");
  assert.equal(host.data.sheetOpen, false);
  assert.equal(host.data.cards.length, 0);
});

test("列表为空时提示还没有提交过申请", async () => {
  const host = page("mine/mine", ready([]));
  await host.load();
  assert.equal(host.data.status, "empty");
  assert.equal(host.data.sheetOpen, false);
});

test("缺头像或用户名时我的弹出卡片，点上方可以关上", async () => {
  const unnamed = person({
    displayName: null,
    displayLabel: "微信用户 3F2A19",
    hasAvatar: false,
  });
  const host = page("mine/mine", ready([], unnamed));
  await host.load();
  assert.equal(host.data.sheetOpen, true);
  assert.equal(host.data.askName, true);
  assert.equal(host.data.askAvatar, true);
  assert.equal(host.data.nickname, "");
  assert.equal(host.data.identityLabel, "微信用户 3F2A19");
  host.onProfileDismiss();
  assert.equal(host.data.sheetOpen, false);
  await host.load();
  assert.equal(host.data.sheetOpen, false);
  host.onHide();
  await host.load();
  assert.equal(host.data.sheetOpen, true);
});

test("两项都有时不再自动弹出，页面只留一个用户名", async () => {
  const host = page("mine/mine", ready([]));
  await host.load();
  assert.equal(host.data.sheetOpen, false);
  assert.equal(host.data.nickname, "南北");
  host.handleProfileTap();
  assert.equal(host.data.sheetOpen, true);
  assert.equal(host.data.askName, true);
  assert.equal(host.data.askAvatar, true);
  const markup = fs.readFileSync(
    new URL("../pages/mine/mine.wxml", import.meta.url),
    "utf8",
  );
  assert.equal(markup.includes("以后再说"), false);
  assert.equal(markup.includes("头像从微信里选"), false);
  assert.equal(markup.includes('type="nickname"'), false);
  assert.match(markup, /wx:if="\{\{showIdentity && nickname\}\}"/);
  assert.match(markup, /wx:elif="\{\{showIdentity && identityLabel\}\}"/);
});

test("只缺一项时卡片只问那一项，保存后关上", async () => {
  const saved = [];
  const profile = person({ hasAvatar: false });
  const host = page("mine/mine", {
    profile: async () => ({ data: profile }),
    reservations: async () => ok({ items: [] }),
    saveProfile: async (patch) => {
      saved.push(patch);
      return { ...profile, hasAvatar: true };
    },
  });
  await host.load();
  assert.equal(host.data.askName, false);
  assert.equal(host.data.askAvatar, true);
  await host.onProfileSave({
    detail: { displayName: "", avatarPath: "wxfile://a.jpg" },
  });
  assert.equal(
    JSON.stringify(saved),
    JSON.stringify([{ avatarPath: "wxfile://a.jpg" }]),
  );
  assert.equal(host.data.sheetOpen, false);
});

test("卡片进入详情走既有的 requestdetail 路由", async () => {
  const host = page("mine/mine", ready([pending]));
  await host.load();
  navigations = [];
  host.handleCardTap({
    currentTarget: { dataset: { id: pending.reservationId } },
  });
  assert.equal(
    navigations[0],
    "/pages/booking/requestdetail?reservationId=" + pending.reservationId,
  );
});

test("我的页面不得自己写支付文案", () => {
  for (const file of [".js", ".wxml"]) {
    const text = fs.readFileSync(
      new URL("pages/mine/mine" + file, root),
      "utf8",
    );
    assert.doesNotMatch(text, /支付|付款|押金|已付|paid|payment/i);
  }
});

test("静默登录失败时我的不展示登录错误，也不把预约说成未开放", async () => {
  let reads = 0;
  app.ensureUser = async () => {
    throw new Error("登录没有完成");
  };
  try {
    const host = page("mine/mine", {
      profile: async () => {
        reads += 1;
        return { data: person() };
      },
      reservations: async () => ok({ items: [pending] }),
    });
    await host.load();
    assert.equal(reads, 0);
    assert.equal(host.data.status, "pending");
    assert.equal(host.data.sheetOpen, false);
    assert.equal(host.data.identityLabel, "");
    assert.equal(host.data.cards.length, 0);
    const markup = fs.readFileSync(
      new URL("../pages/mine/mine.wxml", import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(markup, /登录没有完成/);
    assert.match(markup, /status === 'error'/);
  } finally {
    delete app.ensureUser;
  }
});

test("我的页面已在路由与底栏中登记，且只登记一次", () => {
  const config = JSON.parse(fs.readFileSync(new URL("app.json", root), "utf8"));
  assert.equal(config.pages.filter((p) => p === "pages/mine/mine").length, 1);
  assert.equal(
    config.tabBar.list.filter((i) => i.pagePath === "pages/mine/mine").length,
    1,
  );
  assert.equal(config.tabBar.list.length, 5);
});
