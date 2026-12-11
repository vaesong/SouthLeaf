import { flushPromises, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter } from "vue-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authStoreKey, type AuthStore } from "../auth/store";
import UserDetailView from "./UserDetailView.vue";

const userId = "user-1";

const session = {
  state: {
    identity: { accountId: "operator", permissions: [], expiresAt: "2026-12-13T00:00:00Z" },
  },
} as unknown as AuthStore;

function jsonResponse(body: unknown, headers: Record<string, string> = {}): Response {
  const normalized = Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
  );
  return {
    status: 200,
    ok: true,
    headers: { get: (name: string) => normalized[name.toLowerCase()] ?? null },
    json: vi.fn().mockResolvedValue(body),
  } as unknown as Response;
}

const detail = {
  code: "OK",
  requestId: "user-1",
  data: {
    user: {
      id: userId,
      displayName: null,
      displayLabel: "微信用户 WCA62D",
      shortId: "WCA62D",
      named: false,
      lastSeenAt: "2026-12-04T16:52:00Z",
    },
    note: "小苦蒿\n意向套餐二",
    version: 1,
    createdAt: "2026-12-04T16:00:00Z",
    visitCount: 4,
    shareCount: 0,
    forwardCount: 0,
    reservations: [],
    visits: [
      {
        id: "v3",
        page: "pages/works/works",
        contentId: null,
        shareCardId: null,
        scene: null,
        occurredAt: "2026-12-04T16:50:00Z",
      },
      {
        id: "v2",
        page: "pages/works/works",
        contentId: null,
        shareCardId: null,
        scene: null,
        occurredAt: "2026-12-04T16:48:00Z",
      },
      {
        id: "v1",
        page: "pages/index/index",
        contentId: null,
        shareCardId: "card-1",
        scene: 1008,
        occurredAt: "2026-12-04T16:48:00Z",
      },
      {
        id: "v0",
        page: "pages/about/about",
        contentId: null,
        shareCardId: null,
        scene: null,
        occurredAt: "2026-12-04T13:14:00Z",
      },
    ],
  },
};

const shareChain = {
  code: "OK",
  requestId: "share-1",
  data: {
    id: "card-1",
    page: "pages/index/index",
    contentId: null,
    chain: [
      {
        id: "card-1",
        userId: "u-sender",
        name: "南北",
        page: "pages/index/index",
        createdAt: "2026-12-04T16:40:00Z",
      },
    ],
    opens: [
      {
        userId,
        displayLabel: "微信用户 WCA62D",
        shortId: "WCA62D",
        occurredAt: "2026-12-04T16:48:00Z",
      },
    ],
    forwards: [],
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("UserDetailView", () => {
  it("shows first-line staff note in hero title, page ranking bars, day switcher, and share chain", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(detail, { ETag: '"u1"' }))
      .mockResolvedValueOnce(jsonResponse(shareChain));
    vi.stubGlobal("fetch", fetcher);

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: "/users/:userId", name: "user-detail", component: UserDetailView },
        { path: "/users", name: "users", component: { template: "<div />" } },
      ],
    });
    await router.push(`/users/${userId}`);
    const wrapper = mount(UserDetailView, {
      global: { plugins: [router], provide: { [authStoreKey]: session } },
    });
    await flushPromises();

    expect(wrapper.get(".hero h2").text()).toBe("还没有昵称（小苦蒿）");

    const bars = wrapper.findAll(".bar-item");
    expect(
      bars.map((node) => `${node.get(".bar-name").text()}:${node.get(".bar-num").text()}`),
    ).toEqual(["作品:2 次", "关于:1 次", "首页:1 次"]);

    const dateTabs = wrapper.findAll(".date-item");
    expect(dateTabs.map((node) => node.get("b").text())).toEqual(["12 月 5 日", "12 月 4 日"]);
    expect(dateTabs[0]?.classes()).toContain("active");

    const rows = wrapper.findAll(".ledger-row");
    expect(
      rows.map((node) => `${node.get("time").text()} ${node.get(".ledger-page").text()}`),
    ).toEqual(["00:48 首页", "00:48 作品", "00:50 作品"]);
    expect(rows[0]?.get("time").classes()).not.toContain("same");
    expect(rows[1]?.get("time").classes()).toContain("same");

    await bars[1]!.trigger("click");
    expect(wrapper.findAll(".date-item")[1]?.classes()).toContain("active");
    expect(wrapper.findAll(".ledger-row").map((node) => node.get(".ledger-page").text())).toEqual([
      "关于",
    ]);

    await bars[1]!.trigger("click");

    await wrapper.findAll(".seg button")[1]!.trigger("click");
    expect(wrapper.findAll(".date-item")[0]?.classes()).toContain("active");
    expect(wrapper.findAll(".ledger-row").length).toBe(1);

    await wrapper.get("button.share-btn").trigger("click");
    await flushPromises();
    expect(wrapper.find(".flow-wrap").exists()).toBe(true);
    expect(wrapper.get(".flow-head").text()).toContain("12 月 5 日 00:48 首页");
    expect(wrapper.get(".flow").text()).toContain("南北");

    await wrapper.get("button.flow-close").trigger("click");
    expect(wrapper.find(".flow-wrap").exists()).toBe(false);
  });
});
