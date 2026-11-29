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
const wx = {
  getStorageSync: (key) => (storage.has(key) ? storage.get(key) : ""),
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: (key) => storage.delete(key),
  stopPullDownRefresh() {},
  showToast() {},
  navigateTo: (options) => navigations.push(options.url),
  navigateBack: () => {},
  switchTab: () => {},
  login: (options) => options.success({ code: "test-booking-code" }),
  request: (options) => {
    wx.requests.push(options);
    options.success({
      statusCode: 200,
      data: {
        requestId: "req_1",
        code: "OK",
        message: "",
        data: {
          token: "signed-token-0000",
          customerRef: "cust_0001",
          displayName: "微信用户 3F2A19",
          expiresAt: "2026-10-25T02:00:00Z",
          identity: "WECHAT",
        },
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
      if (id === "../../api/booking.js") return ports;
      if (id === "../../api/user.js" && ports.userApi) return ports.userApi;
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
    commits: 0,
    setData(patch) {
      this.commits++;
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
const packages = () =>
  ok({
    items: [
      { packageVersionRef: "pkgv-synthetic-1", displayName: "虚构演示套餐" },
    ],
  });
const slotPage = () => ok({ items: [slot] });
const requestList = (items = []) => ok({ items });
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

test("an unconfigured booking rule uses the customer sentence, not an internal reason", () => {
  const { createError, PUBLIC_ERROR_MESSAGES } = require("../api/api.js");
  assert.equal(
    PUBLIC_ERROR_MESSAGES.BOOKING_RULES_UNCONFIGURED,
    "暂未开放预约，请稍后再来或直接联系我们",
  );
  assert.equal(
    createError("BOOKING_RULES_UNCONFIGURED").message,
    "暂未开放预约，请稍后再来或直接联系我们",
  );
  assert.notEqual(
    PUBLIC_ERROR_MESSAGES.BOOKING_SERVICE_UNAVAILABLE,
    PUBLIC_ERROR_MESSAGES.BOOKING_RULES_UNCONFIGURED,
  );
});
test("booking entry never offers a payment action or a paid result", () => {
  for (const file of ["wxml", "js"]) {
    const text = fs.readFileSync(
      new URL("pages/booking/booking." + file, root),
      "utf8",
    );
    assert.doesNotMatch(text, /支付|付款|押金|已付|paid|payment/i);
    const detail = fs.readFileSync(
      new URL("pages/booking/requestdetail." + file, root),
      "utf8",
    );
    assert.doesNotMatch(detail, /支付|付款|押金|已付|paid|payment/i);
  }
});

test("booking routes are declared exactly once in the approved route list", () => {
  const pages = JSON.parse(
    fs.readFileSync(new URL("app.json", root), "utf8"),
  ).pages;
  assert.equal(pages.filter((p) => p === "pages/booking/booking").length, 1);
  assert.equal(
    pages.filter((p) => p === "pages/booking/requestdetail").length,
    1,
  );
  assert.equal(new Set(pages).size, pages.length);
});

test("every bound handler exists on the booking page definition", () => {
  for (const route of [
    "pages/booking/booking",
    "pages/booking/requestdetail",
  ]) {
    const host = page(route.replace("pages/", ""));
    const text = fs.readFileSync(new URL(route + ".wxml", root), "utf8");
    for (const match of text.matchAll(
      /bind(?:tap|change|error)="([A-Za-z0-9_]+)"/g,
    ))
      assert.equal(
        typeof host[match[1]],
        "function",
        route + " -> " + match[1],
      );
  }
});

test("booking page presents slots and keeps the selected slot across a reload", async () => {
  const host = page("booking/booking", {
    getPackages: async () => packages(),
    getSlots: async () => slotPage(),
  });
  host.onLoad();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(host.data.status, "success");
  assert.equal(host.data.packageLabels[0], "虚构演示套餐");
  assert.equal(host.data.selectedDay, "2026-10-26");
  assert.equal(host.data.dayNumber, "26");
  assert.equal(host.data.dayMonth, "10月");
  assert.equal(host.data.slotRows[0].label, "10:00");
  host.handleSlotTap({ currentTarget: { dataset: { slot: slot.slotId } } });
  assert.equal(host.data.selectedSlotId, slot.slotId);
  assert.equal(host.data.slotRows[0].active, true);
  assert.ok(host._pendingKey.startsWith("mp-"));
  host.update({
    selectedDay: "2026-11-21",
    earliestDay: "2026-11-21",
    latestDay: "2026-12-21",
    from: "2026-11-21",
    to: "2026-12-21",
    slots: [
      { slotId: "a", localDate: "2026-11-21", localStart: "10:00" },
      { slotId: "b", localDate: "2026-11-22", localStart: "14:00" },
    ],
    selectedSlotId: "",
  });
  host.handleShiftDayTap({ currentTarget: { dataset: { delta: "1" } } });
  assert.equal(host.data.selectedDay, "2026-11-22");
  assert.equal(host.data.dayWeekday, "星期日");
  assert.equal(host.data.slotRows[0].label, "14:00");
  host.handleShiftDayTap({ currentTarget: { dataset: { delta: "-1" } } });
  assert.equal(host.data.selectedDay, "2026-11-21");
  host.handleShiftDayTap({ currentTarget: { dataset: { delta: "-1" } } });
  assert.equal(host.data.selectedDay, "2026-11-21");
  host.handleDayPickTap({ detail: { value: "2026-11-25" } });
  assert.equal(host.data.selectedDay, "2026-11-25");
  assert.equal(host.data.dayNumber, "25");
});

test("submit sends one idempotent request and opens the receipt page", async () => {
  const calls = [];
  const host = page("booking/booking", {
    getPackages: async () => packages(),
    getSlots: async () => slotPage(),
    createRequest: async (key, slotId, ref) => {
      calls.push({ key, slotId, ref });
      return ok(pending);
    },
  });
  navigations = [];
  host.onLoad();
  await new Promise((resolve) => setImmediate(resolve));
  host.handleSlotTap({ currentTarget: { dataset: { slot: slot.slotId } } });
  const key = host._pendingKey;
  await host.submit();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].key, key);
  assert.equal(calls[0].slotId, slot.slotId);
  assert.equal(calls[0].ref, "pkgv-synthetic-1");
  assert.equal(host.data.selectedSlotId, "");
  assert.equal(
    navigations[0],
    "/pages/booking/requestdetail?reservationId=" + pending.reservationId,
  );
});

test("a refused submission is shown and never navigates away", async () => {
  const host = page("booking/booking", {
    getPackages: async () => packages(),
    getSlots: async () => slotPage(),
    createRequest: async () => {
      throw Object.assign(new Error("该时段已被占用，请换一个时段"), {
        code: "BOOKING_SLOT_UNAVAILABLE",
      });
    },
  });
  navigations = [];
  host.onLoad();
  await new Promise((resolve) => setImmediate(resolve));
  host.handleSlotTap({ currentTarget: { dataset: { slot: slot.slotId } } });
  await host.submit();
  assert.equal(navigations.length, 0);
  assert.equal(host.data.error, "该时段已被占用，请换一个时段");
  assert.equal(host.data.submitting, false);
});

test("confirmed request renders the agreement and the settlement notice", () => {
  const order = {
    orderId: "order-1",
    packageDisplayName: "虚构演示套餐",
    currency: "JPY",
    amountMinorUnits: 12345,
    amountLabel: "JP¥12,345",
    slotLabel: "2026-10-26 10:00-11:30",
    capturedAt: "2026-10-26T00:00:00Z",
    settlementNotice: "本阶段不收款，金额仅作记录；到店前请与工作室确认。",
  };
  const host = page("booking/requestdetail", {
    getRequest: async () =>
      ok({
        ...pending,
        status: "CONFIRMED",
        displayStatus: "CONFIRMED",
        order,
      }),
  });
  host.update({ request: { ...pending, displayStatus: "CONFIRMED", order } });
  assert.equal(host.data.statusLabel, "已确认");
  assert.equal(host.data.hasOrder, true);
  assert.equal(host.data.order.amountLabel, "JP¥12,345");
  assert.match(host.data.order.settlementNotice, /不收款/);
});

test("an unknown request is reported as unavailable, not as a generic failure", async () => {
  const host = page("booking/requestdetail", {
    getRequest: async () => {
      throw Object.assign(new Error("预约记录不存在"), {
        code: "BOOKING_RESOURCE_UNAVAILABLE",
      });
    },
  });
  host.update({ id: "66666666-7777-4888-8999-000000000001" });
  await host.load();
  assert.equal(host.data.status, "unavailable");
});

test("booking api stores the session token and sends it with idempotency keys", async () => {
  storage.clear();
  wx.requests = [];
  const api = require("../api/booking.js");
  assert.equal(api.token(), "");
  await api.ensureSession();
  assert.equal(storage.get("southleaf.booking.session"), "signed-token-0000");
  await api.ensureSession();
  assert.equal(wx.requests.length, 1);
  const session = await api.signIn();
  assert.equal(typeof session.token, "string");
  assert.equal(wx.requests.at(-1).method, "POST");
  assert.equal(
    wx.requests.at(-1).url,
    "http://demo.test/api/v1/public/booking/session",
  );
  assert.equal(wx.requests.at(-1).data.loginCode, "test-booking-code");
});

test("hide clears the booking page so stale slots never republish", async () => {
  const host = page("booking/booking", {
    getPackages: async () => packages(),
    getSlots: async () => slotPage(),
  });
  host.onLoad();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(host.data.dataMode, "demo");
  host.onHide();
  assert.equal(host.data.status, "success");
  assert.equal(host.data.dataMode, "demo");
  const commits = host.commits;
  host.onUnload();
  host.update({ status: "success" });
  assert.equal(host.commits, commits);
});

test("看档期不读取用户信息，缺资料时提交先出卡片", async () => {
  const calls = [];
  let reads = 0;
  const userApi = {
    profile: async () => {
      reads += 1;
      return {
        data: {
          displayName: "",
          hasAvatar: false,
          displayLabel: "微信用户 ABCDEF",
        },
      };
    },
    saveProfile: async () => {
      throw new Error("还不到保存");
    },
  };
  const host = page("booking/booking", {
    getPackages: async () => packages(),
    getSlots: async () => slotPage(),
    createRequest: async () => {
      calls.push("create");
      return ok(pending);
    },
    userApi,
  });
  host.onLoad();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reads, 0);
  assert.equal(host.data.status, "success");
  host.handleSlotTap({ currentTarget: { dataset: { slot: slot.slotId } } });
  await host.guardSubmit();
  assert.equal(reads, 1);
  assert.equal(calls.length, 0);
  assert.equal(host.data.sheetOpen, true);
  assert.equal(host.data.askName, true);
  assert.equal(host.data.askAvatar, true);
  host.onProfileDismiss();
  assert.equal(host.data.sheetOpen, false);
  assert.equal(calls.length, 0);
});

test("头像和用户名都保存之后才提交申请", async () => {
  const calls = [];
  const saved = [];
  let profile = { displayName: "南北", hasAvatar: false, displayLabel: "南北" };
  const host = page("booking/booking", {
    getPackages: async () => packages(),
    getSlots: async () => slotPage(),
    createRequest: async () => {
      calls.push("create");
      return ok(pending);
    },
    userApi: {
      profile: async () => ({ data: profile }),
      saveProfile: async (patch) => {
        saved.push(patch);
        profile = {
          displayName: patch.displayName || profile.displayName,
          displayLabel: patch.displayName || profile.displayLabel,
          hasAvatar: true,
        };
        return profile;
      },
    },
  });
  navigations = [];
  host.onLoad();
  await new Promise((resolve) => setImmediate(resolve));
  host.handleSlotTap({ currentTarget: { dataset: { slot: slot.slotId } } });
  await host.guardSubmit();
  assert.equal(calls.length, 0);
  assert.equal(host.data.askName, false);
  assert.equal(host.data.askAvatar, true);
  await host.onProfileSave({
    detail: { avatarPath: "wxfile://a.jpg", displayName: "" },
  });
  assert.equal(
    JSON.stringify(saved),
    JSON.stringify([{ avatarPath: "wxfile://a.jpg" }]),
  );
  assert.equal(calls.length, 1);
  assert.equal(host.data.sheetOpen, false);
  assert.equal(
    navigations[0],
    "/pages/booking/requestdetail?reservationId=" + pending.reservationId,
  );
});

test("提交时静默登录失败就停在预约页，不读取资料", async () => {
  const calls = [];
  const toasts = [];
  let reads = 0;
  const previousToast = wx.showToast;
  wx.showToast = (options) => toasts.push(options.title);
  app.ensureUser = async () => {
    throw new Error("登录没有完成");
  };
  try {
    const host = page("booking/booking", {
      getPackages: async () => packages(),
      getSlots: async () => slotPage(),
      createRequest: async () => {
        calls.push("create");
        return ok(pending);
      },
      userApi: {
        profile: async () => {
          reads += 1;
          return {
            data: {
              displayName: "南北",
              hasAvatar: true,
              displayLabel: "南北",
            },
          };
        },
      },
    });
    navigations = [];
    host.onLoad();
    await new Promise((resolve) => setImmediate(resolve));
    host.handleSlotTap({ currentTarget: { dataset: { slot: slot.slotId } } });
    await host.guardSubmit();
    assert.equal(reads, 0);
    assert.equal(calls.length, 0);
    assert.equal(navigations.length, 0);
    assert.equal(host.data.sheetOpen, false);
    assert.equal(toasts.at(-1), "这次没有发出");
  } finally {
    delete app.ensureUser;
    wx.showToast = previousToast;
  }
});

test("资料读不到时不提交申请", async () => {
  const calls = [];
  const toasts = [];
  const previousToast = wx.showToast;
  wx.showToast = (options) => toasts.push(options.title);
  const host = page("booking/booking", {
    getPackages: async () => packages(),
    getSlots: async () => slotPage(),
    createRequest: async () => {
      calls.push("create");
      return ok(pending);
    },
    userApi: {
      profile: async () => {
        throw Object.assign(new Error("请重新进入小程序"), {
          code: "USER_SESSION_REQUIRED",
        });
      },
    },
  });
  host.onLoad();
  await new Promise((resolve) => setImmediate(resolve));
  host.handleSlotTap({ currentTarget: { dataset: { slot: slot.slotId } } });
  await host.guardSubmit();
  assert.equal(calls.length, 0);
  assert.equal(host.data.sheetOpen, false);
  assert.equal(toasts.at(-1), "资料没有读到");
  wx.showToast = previousToast;
});
