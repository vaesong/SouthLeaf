const booking = require("../../api/booking.js");
const userApi = require("../../api/user.js");
const { gaps } = require("../../user/profile.js");
const { getBrand } = require("../../api/public.js");
const { ready, showing } = require("../../presentation/copy.js");
const { commit } = require("../../presentation/page-state.js");
const { slotLabel } = require("../../presentation/booking-views.js");

const CARE_CODES = [
  "PUBLIC_SERVICE_UNAVAILABLE",
  "BOOKING_SERVICE_UNAVAILABLE",
  "BOOKING_RULES_UNCONFIGURED",
  "BOOKING_IDENTITY_PROVIDER_UNCONFIGURED",
  "BOOKING_PACKAGE_CATALOG_UNCONFIGURED",
];
const careStatus = (error) =>
  CARE_CODES.indexOf(error && error.code) >= 0 ? "unavailable" : "error";

const two = (value) => (value < 10 ? "0" + value : "" + value);
const dayOffset = (days) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return (
    date.getFullYear() +
    "-" +
    two(date.getMonth() + 1) +
    "-" +
    two(date.getDate())
  );
};
const newKey = () =>
  "mp-" +
  Date.now().toString(36) +
  "-" +
  Math.random().toString(36).slice(2, 10);

const firstBookableDay = (slots) => {
  for (const slot of slots || []) {
    if (slot && slot.localDate) return slot.localDate;
  }
  return "";
};
const dayHasSlot = (slots, day) =>
  (slots || []).some((slot) => slot && slot.localDate === day);
const WEEKDAYS = [
  "星期日",
  "星期一",
  "星期二",
  "星期三",
  "星期四",
  "星期五",
  "星期六",
];
const shiftDay = (iso, delta) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!match || (delta !== 1 && delta !== -1)) return "";
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  date.setDate(date.getDate() + delta);
  return (
    date.getFullYear() +
    "-" +
    two(date.getMonth() + 1) +
    "-" +
    two(date.getDate())
  );
};
const dayParts = (iso) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!match) return { dayMonth: "", dayNumber: "", dayWeekday: "" };
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Number(match[1]), month - 1, day);
  return {
    dayMonth: month + "月",
    dayNumber: String(day),
    dayWeekday: WEEKDAYS[date.getDay()] || "",
  };
};

function present(data) {
  const selectedDay = data.selectedDay || "";
  const visible = selectedDay
    ? (data.slots || []).filter((slot) => slot.localDate === selectedDay)
    : [];
  return {
    ...data,
    selectedDay,
    ...dayParts(selectedDay),
    canShiftEarlier: Boolean(
      selectedDay && data.earliestDay && selectedDay > data.earliestDay,
    ),
    canShiftLater: Boolean(
      selectedDay && data.latestDay && selectedDay < data.latestDay,
    ),
    slotRows: visible.map((slot) => ({
      slotId: slot.slotId,
      label: slot.localStart || slotLabel(slot),
      active: slot.slotId === data.selectedSlotId,
    })),
    packageLabels: (data.packages || []).map((item) => item.displayName),
    copy: ready(data.copy),
  };
}

Page({
  data: present({
    status: "loading",
    errorMessage: "",
    error: "",
    message: "",
    packages: [],
    packageIndex: 0,
    packageLabels: [],
    from: "",
    to: "",
    earliestDay: "",
    latestDay: "",
    selectedDay: "",
    slots: [],
    slotRows: [],
    selectedSlotId: "",
    submitting: false,
    dataMode: "",
    studioPhone: "",
    studioWechat: "",
    copy: {},
    sheetOpen: false,
    askName: false,
    askAvatar: false,
    sheetNickname: "",
    sheetHasAvatar: false,
    sheetAvatarSrc: "",
  }),
  update(patch) {
    commit(this, present, patch);
  },
  onLoad() {
    this._generation = 0;
    this._pendingKey = "";
    this.update({
      from: dayOffset(0),
      to: dayOffset(6),
      earliestDay: dayOffset(0),
      latestDay: dayOffset(30),
    });
    require("../../user/track.js").enter(this);
    this.load();
  },
  onHide() {
    this._hidden = true;
    this._generation++;
  },
  onUnload() {
    this._unloaded = true;
    this._generation++;
  },
  onShow() {
    require("../../user/track.js").enter(this);
    if (this._hidden) {
      this._hidden = false;
      this.load();
    }
  },
  async onPullDownRefresh() {
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
  async load() {
    const version = ++this._generation;
    if (!showing(this.data.status))
      this.update({ status: "loading", errorMessage: "" });
    try {
      const [packages, slots] = await Promise.all([
        booking.getPackages(),
        booking.getSlots(this.data.from, this.data.to),
      ]);
      if (version !== this._generation) return;
      const items = slots.data.items || [];
      const selectedDay =
        (dayHasSlot(items, this.data.selectedDay) && this.data.selectedDay) ||
        firstBookableDay(items) ||
        this.data.selectedDay ||
        this.data.from;
      this.update({
        packages: packages.data.items,
        slots: items,
        selectedDay,
        dataMode: slots.meta.dataMode,
        copy: packages.copy || {},
        status: packages.data.items.length ? "success" : "empty",
      });
    } catch (error) {
      if (version !== this._generation) return;
      this.update({
        packages: [],
        slots: [],
        copy: {},
        status: careStatus(error),
        errorMessage: "",
      });
      this.loadStudioContact();
    }
  },
  async loadStudioContact() {
    const version = this._generation;
    try {
      const brand = await getBrand();
      if (version !== this._generation || this._unloaded) return;
      const channels =
        brand.contact && Array.isArray(brand.contact.channels)
          ? brand.contact.channels
          : [];
      const wechat = channels.find((item) => item.platform === "wechat");
      this.update({
        studioPhone: brand.phone || "",
        studioWechat: wechat && wechat.account ? wechat.account : "",
        copy: brand.copy || {},
      });
    } catch (_error) {
      /* 联系方式暂时读不到时，关怀卡仍保留拨打和返回作品。 */
    }
  },
  async reloadSlots() {
    const version = ++this._generation;
    this.update({ status: "loading" });
    try {
      const response = await booking.getSlots(this.data.from, this.data.to);
      if (version !== this._generation) return;
      this.update({
        slots: response.data.items || [],
        selectedDay: this.data.selectedDay,
        dataMode: response.meta.dataMode,
        status: "success",
      });
    } catch (error) {
      if (version !== this._generation) return;
      this.update({
        status: careStatus(error),
        errorMessage: "",
      });
      this.loadStudioContact();
    }
  },
  async submit() {
    if (!this.data.selectedSlotId || this.data.submitting) return;
    const pkg = this.data.packages[this.data.packageIndex];
    if (!pkg) {
      this.update({ error: "" });
      return;
    }
    const version = ++this._generation;
    this._pendingKey = this._pendingKey || newKey();
    this.update({ submitting: true, error: "", message: "" });
    try {
      const response = await booking.createRequest(
        this._pendingKey,
        this.data.selectedSlotId,
        pkg.packageVersionRef,
      );
      if (version !== this._generation) return;
      this._pendingKey = "";
      this.update({
        submitting: false,
        selectedSlotId: "",
        message:
          (this.data.copy.booking && this.data.copy.booking.pendingHint) || "",
      });
      wx.navigateTo({
        url:
          "/pages/booking/requestdetail?reservationId=" +
          encodeURIComponent(response.data.reservationId),
      });
    } catch (error) {
      if (version !== this._generation) return;
      this.update({
        submitting: false,
        error: (error && error.message) || "",
      });
    }
  },
  handlePackageChange(event) {
    this.update({ packageIndex: Number(event.detail.value) || 0 });
  },
  handlePackagePillTap(event) {
    const index = Number(event.currentTarget.dataset.index);
    if (!Number.isInteger(index) || index < 0) return;
    this.update({ packageIndex: index });
  },
  chooseDay(day) {
    if (!day || day === this.data.selectedDay) return;
    if (this.data.earliestDay && day < this.data.earliestDay) return;
    if (this.data.latestDay && day > this.data.latestDay) return;
    this.update({ selectedDay: day, selectedSlotId: "" });
    const known = dayHasSlot(this.data.slots, day);
    const inside = day >= this.data.from && day <= this.data.to;
    if (!known && !inside) {
      this.update({ from: day, to: day });
      this.reloadSlots();
    }
  },
  handleShiftDayTap(event) {
    const delta = Number(event.currentTarget.dataset.delta);
    this.chooseDay(shiftDay(this.data.selectedDay, delta));
  },
  handleDayPickTap(event) {
    this.chooseDay(event.detail.value);
  },
  handleSlotTap(event) {
    const slotId = event.currentTarget.dataset.slot;
    if (!slotId || slotId === this.data.selectedSlotId) return;
    this._pendingKey = newKey();
    this.update({ selectedSlotId: slotId, error: "" });
  },
  handleSubmitTap() {
    return this.guardSubmit();
  },
  async guardSubmit() {
    if (
      !this.data.selectedSlotId ||
      this.data.submitting ||
      this.data.sheetOpen ||
      this._savingProfile
    )
      return;
    const app = getApp();
    if (typeof app.ensureUser === "function") {
      try {
        await app.ensureUser();
      } catch (error) {
        wx.showToast({ title: "这次没有发出", icon: "none" });
        return;
      }
    }
    let profile;
    try {
      profile = (await userApi.profile()).data;
    } catch (error) {
      wx.showToast({ title: "资料没有读到", icon: "none" });
      return;
    }
    const gap = gaps(profile);
    if (!gap.complete) {
      this.update({
        sheetOpen: true,
        askName: gap.askName,
        askAvatar: gap.askAvatar,
        sheetNickname: gap.nickname,
        sheetHasAvatar: gap.hasAvatar,
        sheetAvatarSrc: "",
      });
      return;
    }
    await this.submit();
  },
  async onProfileSave(event) {
    if (this._savingProfile) return;
    const detail = (event && event.detail) || {};
    const patch = {};
    if (detail.avatarPath) patch.avatarPath = detail.avatarPath;
    if (this.data.askName)
      patch.displayName = (detail.displayName || "").trim();
    if (this.data.askName && !patch.displayName) return;
    if (this.data.askAvatar && !patch.avatarPath && !this.data.sheetHasAvatar)
      return;
    this._savingProfile = true;
    try {
      const profile = await userApi.saveProfile(patch);
      const gap = gaps(profile);
      if (!gap.complete) {
        this.update({
          sheetOpen: true,
          askName: gap.askName,
          askAvatar: gap.askAvatar,
          sheetNickname: gap.nickname,
          sheetHasAvatar: gap.hasAvatar,
        });
        wx.showToast({ title: "没有保存", icon: "none" });
        return;
      }
      this.update({ sheetOpen: false });
      await this.submit();
    } catch (error) {
      wx.showToast({ title: "没有保存", icon: "none" });
    } finally {
      this._savingProfile = false;
    }
  },
  onProfileDismiss() {
    this.update({ sheetOpen: false });
  },
  handleRetryTap() {
    this.load();
  },
  handleMineTap() {
    wx.switchTab({ url: "/pages/mine/mine" });
  },
  handleBackTap() {
    wx.navigateBack({
      fail: () => wx.switchTab({ url: "/pages/package/package" }),
    });
  },
  handleCallPhoneTap() {
    const phone = this.data.studioPhone;
    if (!phone) {
      const title = this.data.copy.booking.phoneUnavailable;
      if (title) wx.showToast({ title, icon: "none" });
      return;
    }
    wx.makePhoneCall({ phoneNumber: phone });
  },
  handleCopyWechatTap() {
    const account = this.data.studioWechat;
    if (!account) {
      const title = this.data.copy.booking.wechatUnavailable;
      if (title) wx.showToast({ title, icon: "none" });
      return;
    }
    wx.setClipboardData({
      data: account,
      fail: () => {
        const title = this.data.copy.booking.copyWechatFailed;
        if (title) wx.showToast({ title, icon: "none" });
      },
    });
  },
  handleGoWorksTap() {
    wx.switchTab({ url: "/pages/works/works" });
  },
});
