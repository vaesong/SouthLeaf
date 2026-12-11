<script setup lang="ts">
import { computed, inject, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { authStoreKey } from "../auth/store";
import { formatClock, formatDate, formatSeen, reservationStatusLabel } from "../content/format";
import {
  AdminUserApi,
  UserApiError,
  type ShareChain,
  type SharePerson,
  type UserDetail,
  type UserReservation,
  type UserVisit,
} from "../users/api";
import { groupVisitsByDay, noteTitleTag, rankVisitPages, type VisitDay } from "../users/visitDays";

const PAGE_LABELS: Record<string, string> = {
  "pages/index/index": "首页",
  "pages/works/works": "作品",
  "pages/works/workdetail": "作品详情",
  "pages/package/package": "套餐",
  "pages/package/pkgdetail": "套餐详情",
  "pages/about/about": "关于",
  "pages/booking/booking": "预约",
  "pages/booking/requestdetail": "预约详情",
  "pages/mine/mine": "我的",
};

const api = new AdminUserApi();
const auth = inject(authStoreKey);
const route = useRoute();
const router = useRouter();
const canWrite = computed(
  () => auth?.state.identity?.permissions.includes("USER_PROFILE_WRITE") ?? false,
);
const detail = ref<UserDetail | null>(null);
const etag = ref("");
const name = ref("");
const note = ref("");
const notice = ref("");
const chain = ref<ShareChain | null>(null);
const chainId = ref("");
const chainLabel = ref("");
const loading = ref(true);

const visitMode = ref<"all" | "share">("all");
const pageFilter = ref<string | null>(null);
const activeDayKey = ref("");

const noteTag = computed(() => noteTitleTag(detail.value?.note));
const allVisits = computed(() => detail.value?.visits ?? []);
const modeVisits = computed(() =>
  allVisits.value.filter((visit) => visitMode.value === "all" || Boolean(visit.shareCardId)),
);
const pageRanks = computed(() => rankVisitPages(modeVisits.value, pageLabel));
const days = computed(() => groupVisitsByDay(allVisits.value));

const visitCountCaption = computed(() => {
  const total = detail.value?.visitCount ?? 0;
  const shown = allVisits.value.length;
  if (shown === 0) return "";
  if (total > shown) return `共 ${total} 次 · 显示近 ${shown} 条`;
  return `共 ${shown} 次`;
});

function matchesVisit(visit: UserVisit) {
  if (visitMode.value === "share" && !visit.shareCardId) return false;
  if (pageFilter.value && visit.page !== pageFilter.value) return false;
  return true;
}

function dayMatchCount(day: VisitDay<UserVisit>) {
  return day.visits.filter(matchesVisit).length;
}

const activeDayVisits = computed(() => {
  const current = days.value.find((day) => day.key === activeDayKey.value) ?? days.value[0];
  if (!current) return [];
  return current.visits.filter(matchesVisit);
});

const emptyFilterText = computed(() => {
  if (pageFilter.value) return `这一天没有访问「${pageLabel(pageFilter.value)}」的记录。`;
  if (visitMode.value === "share") return "这一天没有从分享进入的记录。";
  return "这一天没有访问记录。";
});

function ensureActiveDay() {
  if (days.value.length === 0) {
    activeDayKey.value = "";
    return;
  }
  const current = days.value.find((day) => day.key === activeDayKey.value);
  if (current && dayMatchCount(current) > 0) return;
  const firstWithMatches = days.value.find((day) => dayMatchCount(day) > 0);
  activeDayKey.value = (firstWithMatches ?? current ?? days.value[0]).key;
}

watch([days, visitMode, pageFilter], ensureActiveDay, { immediate: true });

function setVisitMode(mode: "all" | "share") {
  if (visitMode.value === mode) return;
  visitMode.value = mode;
  pageFilter.value = null;
}

function togglePageFilter(page: string) {
  pageFilter.value = pageFilter.value === page ? null : page;
}

function isSameClockAsPrev(index: number) {
  if (index <= 0) return false;
  const prev = activeDayVisits.value[index - 1];
  const curr = activeDayVisits.value[index];
  if (!prev || !curr) return false;
  return formatClock(prev.occurredAt) === formatClock(curr.occurredAt);
}

function pageLabel(page: string) {
  return PAGE_LABELS[page] ?? page;
}

function guestName(label: string, shortId: string) {
  return label === `微信用户 ${shortId}` ? "还没有昵称" : label;
}

function personName(person: SharePerson) {
  return guestName(person.displayLabel, person.shortId);
}

function userName() {
  const current = detail.value?.user;
  if (!current?.named || !current.displayName) return "还没有昵称";
  return current.displayName;
}

function initial() {
  const current = detail.value?.user;
  if (!current?.named || !current.displayName) return "微";
  return current.displayName.slice(0, 1);
}

function slotLabel(item: UserReservation) {
  if (!item.localDate || !item.localStart || !item.localEnd) return "未指定时段";
  return `${item.localDate} ${item.localStart}–${item.localEnd}`;
}

function tone(status: string) {
  if (status === "PENDING_CONFIRMATION") return "warn";
  if (status === "CONFIRMED") return "live";
  return "off";
}

function closeShare() {
  chain.value = null;
  chainId.value = "";
  chainLabel.value = "";
}

async function load() {
  loading.value = true;
  notice.value = "";
  closeShare();
  visitMode.value = "all";
  pageFilter.value = null;
  activeDayKey.value = "";
  try {
    const result = await api.detail(String(route.params.userId));
    detail.value = result.user;
    etag.value = result.etag;
    name.value = result.user.user.displayName ?? "";
    note.value = result.user.note ?? "";
  } catch (error) {
    detail.value = null;
    notice.value = error instanceof UserApiError ? error.message : "用户资料暂时无法读取。";
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!detail.value) return;
  notice.value = "";
  try {
    const result = await api.save(detail.value.user.id, etag.value, name.value, note.value);
    detail.value = result.user;
    etag.value = result.etag;
    name.value = result.user.user.displayName ?? "";
    note.value = result.user.note ?? "";
    notice.value = "已保存。";
  } catch (error) {
    notice.value = error instanceof UserApiError ? error.message : "没有保存成功。";
    if (error instanceof UserApiError && error.status === 409) await load();
  }
}

async function openShare(visit: UserVisit) {
  const id = visit.shareCardId;
  if (!id) return;
  if (chainId.value === id) {
    closeShare();
    return;
  }
  notice.value = "";
  try {
    chain.value = await api.share(id);
    chainId.value = id;
    chainLabel.value = `${formatDate(visit.occurredAt)} ${formatClock(visit.occurredAt)} ${pageLabel(visit.page)}`;
  } catch (error) {
    notice.value = error instanceof UserApiError ? error.message : "传播路径暂时无法读取。";
  }
}

function hideImage(event: Event) {
  const image = event.target;
  if (image instanceof HTMLImageElement) image.style.display = "none";
}

function openReservation(id: string) {
  void router.push({ name: "bookings", query: { reservation: id } });
}

function openUser(id: string) {
  void router.push({ name: "user-detail", params: { userId: id } });
}

onMounted(() => void load());
watch(
  () => route.params.userId,
  () => void load(),
);
</script>

<template>
  <p v-if="loading">正在读取。</p>
  <p v-else-if="!detail">{{ notice || "没有找到这位用户。" }}</p>
  <div v-else>
    <button class="back" type="button" @click="router.push({ name: 'users' })">‹ 返回用户</button>
    <section class="hero">
      <span class="code">{{ detail.user.shortId }}</span>
      <div class="hero-top">
        <span class="face" aria-hidden="true">
          {{ initial() }}
          <img :src="`/api/admin/v1/users/${detail.user.id}/avatar`" alt="" @error="hideImage" />
        </span>
        <div>
          <h2>
            <span :class="{ quiet: !detail.user.named }">{{ userName() }}</span
            ><span v-if="noteTag" class="note-tag">（{{ noteTag }}）</span>
          </h2>
          <p class="when">
            {{ formatDate(detail.createdAt) }} 第一次来 ·
            {{ formatSeen(detail.user.lastSeenAt) }} 还在
          </p>
        </div>
      </div>
      <div class="meters">
        <div class="meter">
          <b>{{ detail.visitCount }}</b
          ><span>次打开</span>
        </div>
        <div class="meter">
          <b>{{ detail.shareCount }}</b
          ><span>次分享</span>
        </div>
        <div class="meter">
          <b>{{ detail.forwardCount }}</b
          ><span>次转发</span>
        </div>
      </div>
    </section>
    <section class="card route">
      <div class="card-head route-head">
        <div class="route-title">
          <h3>走过的页面</h3>
          <span v-if="visitCountCaption" class="route-sub">{{ visitCountCaption }}</span>
        </div>
        <div v-if="days.length > 0" class="seg" role="group" aria-label="足迹筛选">
          <button
            type="button"
            :class="{ active: visitMode === 'all' }"
            @click="setVisitMode('all')"
          >
            全部
          </button>
          <button
            type="button"
            :class="{ active: visitMode === 'share' }"
            @click="setVisitMode('share')"
          >
            仅分享进入
          </button>
        </div>
      </div>
      <div v-if="days.length === 0" class="pad">
        <p class="empty-line">还没有访问记录。</p>
      </div>
      <template v-else>
        <div v-if="pageRanks.length > 0" class="overview">
          <div class="overview-head">
            <span>常看页面（点击可按页面筛选下方记录）</span>
            <span v-if="pageFilter" class="filter-hint">
              已筛选「{{ pageLabel(pageFilter) }}」· 再次点击取消
            </span>
          </div>
          <div class="bar-grid">
            <button
              v-for="item in pageRanks"
              :key="item.page"
              type="button"
              class="bar-item"
              :class="{ active: pageFilter === item.page }"
              @click="togglePageFilter(item.page)"
            >
              <span class="bar-name">{{ item.label }}</span>
              <span class="bar-track" aria-hidden="true">
                <span class="bar-fill" :style="{ width: `${item.percent}%` }"></span>
              </span>
              <span class="bar-num">{{ item.count }} 次</span>
            </button>
          </div>
        </div>
        <div class="split">
          <div class="date-list" role="tablist" aria-label="按日期查看">
            <button
              v-for="day in days"
              :key="day.key"
              type="button"
              role="tab"
              :aria-selected="day.key === activeDayKey"
              class="date-item"
              :class="{ active: day.key === activeDayKey }"
              @click="activeDayKey = day.key"
            >
              <span>
                <b>{{ day.label }}</b>
                <small v-if="day.sub">{{ day.sub }}</small>
              </span>
              <span class="date-cnt">{{ dayMatchCount(day) }} 次</span>
            </button>
          </div>
          <div class="ledger">
            <p v-if="activeDayVisits.length === 0" class="empty-line ledger-empty">
              {{ emptyFilterText }}
            </p>
            <div v-for="(visit, index) in activeDayVisits" :key="visit.id" class="ledger-row">
              <time :class="{ same: isSameClockAsPrev(index) }">{{
                formatClock(visit.occurredAt)
              }}</time>
              <span class="ledger-page">{{ pageLabel(visit.page) }}</span>
              <button
                v-if="visit.shareCardId"
                type="button"
                class="share-btn"
                :class="{ open: chainId === visit.shareCardId }"
                @click="openShare(visit)"
              >
                从分享进来 ›
              </button>
              <span v-else></span>
            </div>
          </div>
        </div>
        <div v-if="chain" class="flow-wrap">
          <div class="flow-head">
            <span>传播路径 · {{ chainLabel }}</span>
            <button type="button" class="flow-close" @click="closeShare">收起</button>
          </div>
          <div class="flow">
            <template v-for="(hop, index) in chain.chain" :key="hop.id">
              <span v-if="index > 0" class="arrow">→</span>
              <div class="node">
                <small>发出</small>
                <b>{{ hop.name }}</b>
                <small>{{ pageLabel(hop.page) }}</small>
              </div>
            </template>
            <template v-for="person in chain.opens" :key="person.userId + person.occurredAt">
              <span class="arrow">→</span>
              <button class="node link" type="button" @click="openUser(person.userId)">
                <small>打开</small>
                <b>{{ personName(person) }}</b>
                <small>{{ formatSeen(person.occurredAt) }}</small>
              </button>
            </template>
            <template
              v-for="person in chain.forwards"
              :key="'f' + person.userId + person.occurredAt"
            >
              <span class="arrow">→</span>
              <button class="node link" type="button" @click="openUser(person.userId)">
                <small>转发</small>
                <b>{{ personName(person) }}</b>
                <small>{{ formatSeen(person.occurredAt) }}</small>
              </button>
            </template>
          </div>
        </div>
      </template>
    </section>
    <div class="two">
      <section class="card">
        <div class="card-head"><h3>预约</h3></div>
        <div class="pad">
          <p v-if="detail.reservations.length === 0" class="empty-line">
            还没有和这位用户对上的预约。
          </p>
          <button
            v-for="item in detail.reservations"
            :key="item.id"
            class="booking"
            type="button"
            @click="openReservation(item.id)"
          >
            <span
              ><b>{{ slotLabel(item) }}</b></span
            >
            <span class="chip" :class="tone(item.status)"
              ><i></i>{{ reservationStatusLabel(item.status) }}</span
            >
          </button>
        </div>
      </section>
      <section class="card">
        <div class="card-head"><h3>用户名</h3></div>
        <form class="pad" @submit.prevent="save">
          <div class="field">
            <label for="username">用户名</label>
            <input
              id="username"
              v-model="name"
              class="input"
              maxlength="32"
              placeholder="还没有昵称"
              :disabled="!canWrite"
            />
          </div>
          <div class="field">
            <label for="user-note">备注</label>
            <textarea
              id="user-note"
              v-model="note"
              class="textarea"
              maxlength="500"
              rows="4"
              placeholder="只在后台可见"
              :disabled="!canWrite"
            />
          </div>
          <div>
            <button v-if="canWrite" class="btn btn-primary" type="submit">保存</button>
          </div>
          <p v-if="notice" class="hint">{{ notice }}</p>
        </form>
      </section>
    </div>
  </div>
</template>

<style scoped>
.back {
  display: inline-flex;
  margin-bottom: 16px;
  border: 0;
  background: none;
  color: var(--ink-2);
  padding: 0;
  cursor: pointer;
}
.hero {
  position: relative;
  overflow: hidden;
  padding: 28px 28px 22px;
  border-radius: 22px;
  color: #fff6ec;
  background:
    radial-gradient(circle at 92% -10%, rgba(243, 194, 122, 0.55), transparent 34%),
    linear-gradient(145deg, #2c261f 0%, #4a3428 68%, #6d3b4a 100%);
}
.hero-top {
  display: flex;
  align-items: center;
  gap: 18px;
}
.hero h2 {
  font-family: var(--serif);
  font-size: 40px;
  font-weight: 500;
  line-height: 1.15;
}
.hero h2 .quiet {
  color: rgba(255, 246, 236, 0.72);
}
.hero h2 .note-tag {
  color: #fff6ec;
  font-size: 0.72em;
  font-weight: 400;
}
.when {
  margin-top: 8px;
  color: rgba(255, 246, 236, 0.72);
}
.code {
  position: absolute;
  top: 16px;
  right: 18px;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 11px;
  letter-spacing: 0.08em;
  color: rgba(255, 246, 236, 0.38);
}
.face {
  position: relative;
  width: 72px;
  height: 72px;
  border-radius: 50%;
  overflow: hidden;
  flex: none;
  display: grid;
  place-items: center;
  background: #efe4d8;
  color: var(--accent-2);
  font-family: var(--serif);
  font-size: 28px;
}
.face img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.meters {
  display: flex;
  margin-top: 22px;
  border-top: 1px solid rgba(255, 246, 236, 0.14);
}
.meter {
  flex: 1;
  min-width: 0;
  padding: 14px 16px 0 0;
}
.meter + .meter {
  padding-left: 16px;
  border-left: 1px solid rgba(255, 246, 236, 0.14);
}
.meter b {
  display: block;
  font-family: var(--serif);
  font-size: 32px;
  line-height: 1;
}
.meter span {
  font-size: 12px;
  color: rgba(255, 246, 236, 0.68);
}
.route {
  margin-top: 16px;
  overflow: hidden;
}
.route-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 15px 22px;
  border-bottom: 1px solid var(--line-2);
}
.route-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.route-sub {
  color: var(--ink-3);
  font-size: 12px;
}
.empty-line {
  color: var(--ink-3);
  font-size: 12px;
}
.pad {
  padding: 16px 22px 22px;
}
.seg {
  display: inline-flex;
  padding: 3px;
  border-radius: 10px;
  background: var(--sunk);
  border: 1px solid var(--line);
}
.seg button {
  border: 0;
  background: none;
  padding: 3px 10px;
  border-radius: 7px;
  font-size: 12px;
  color: var(--ink-2);
  cursor: pointer;
}
.seg button.active {
  background: var(--card);
  color: var(--ink);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(42, 37, 31, 0.08);
}
.overview {
  padding: 14px 22px 16px;
  background: #fcf9f4;
  border-bottom: 1px solid var(--line-2);
}
.overview-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
  font-size: 12px;
  color: var(--ink-3);
}
.filter-hint {
  color: var(--accent-2);
}
.bar-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 28px;
}
.bar-item {
  display: grid;
  grid-template-columns: 68px 1fr 44px;
  align-items: center;
  gap: 10px;
  padding: 3px 6px;
  margin: 0 -6px;
  border-radius: 8px;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.bar-item:hover {
  background: rgba(166, 90, 52, 0.06);
}
.bar-item.active {
  background: var(--accent-soft);
}
.bar-name {
  font-size: 13px;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.bar-item.active .bar-name {
  color: var(--accent-2);
  font-weight: 600;
}
.bar-track {
  display: block;
  height: 7px;
  border-radius: 999px;
  background: #ede4d8;
  overflow: hidden;
}
.bar-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #d7a988, var(--accent));
}
.bar-num {
  text-align: right;
  font-size: 12px;
  color: var(--ink-2);
  font-variant-numeric: tabular-nums;
}
.split {
  display: grid;
  grid-template-columns: 204px minmax(0, 1fr);
  height: 280px;
}
.date-list {
  border-right: 1px solid var(--line-2);
  background: var(--sunk);
  padding: 10px;
  overflow-y: auto;
}
.date-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 9px 12px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.date-item + .date-item {
  margin-top: 4px;
}
.date-item:hover {
  background: rgba(255, 253, 249, 0.75);
}
.date-item.active {
  background: var(--card);
  box-shadow: 0 1px 3px rgba(60, 40, 20, 0.08);
}
.date-item b {
  display: block;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}
.date-item small {
  color: var(--ink-3);
  font-size: 12px;
}
.date-cnt {
  font-size: 12px;
  color: var(--ink-2);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ledger {
  overflow-y: auto;
  padding: 6px 22px 12px;
}
.ledger-empty {
  padding: 18px 0;
}
.ledger-row {
  display: grid;
  grid-template-columns: 60px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  padding: 9px 0;
  border-bottom: 1px solid var(--line-2);
}
.ledger-row:last-child {
  border-bottom: 0;
}
.ledger-row time {
  color: var(--ink-2);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.ledger-row time.same {
  color: #ccc1b3;
}
.ledger-page {
  font-weight: 500;
}
.share-btn {
  border: 0;
  background: var(--accent-soft);
  color: var(--accent-2);
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 12px;
  cursor: pointer;
}
.share-btn:hover {
  background: #efd8c7;
}
.share-btn.open {
  box-shadow: 0 0 0 2px rgba(166, 90, 52, 0.28);
  font-weight: 600;
}
.flow-wrap {
  padding: 14px 22px 18px;
  border-top: 1px solid var(--line-2);
  background: #fcf9f4;
}
.flow-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  font-size: 12px;
  color: var(--ink-3);
}
.flow-close {
  border: 0;
  background: none;
  color: var(--ink-2);
  font-size: 12px;
  cursor: pointer;
}
.flow {
  display: flex;
  align-items: stretch;
  gap: 10px;
  flex-wrap: wrap;
}
.node {
  flex: 1;
  min-width: 140px;
  padding: 14px 16px;
  border-radius: 16px;
  background: var(--card);
  border: 1px solid var(--line);
  text-align: left;
}
.node.link {
  cursor: pointer;
}
.node b {
  display: block;
  font-family: var(--serif);
  font-size: 18px;
}
.node small {
  color: var(--ink-3);
}
.arrow {
  align-self: center;
  color: var(--accent);
  font-size: 20px;
}
.two {
  display: grid;
  grid-template-columns: 1.2fr 0.8fr;
  gap: 16px;
  margin-top: 16px;
}
.booking {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 12px 0;
  border: 0;
  border-top: 1px solid var(--line-2);
  background: none;
  text-align: left;
  cursor: pointer;
}
.booking b,
.booking small {
  display: block;
}
.booking small {
  color: var(--ink-3);
}
.chip {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: 12px;
  flex: none;
}
.chip i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.chip.warn {
  background: var(--gold-soft);
  color: #86641f;
}
.chip.live {
  background: var(--sage-soft);
  color: var(--sage);
}
.chip.off {
  background: #eee8df;
  color: var(--ink-3);
}
.textarea {
  min-height: 96px;
  resize: vertical;
}
@media (max-width: 900px) {
  .two,
  .bar-grid {
    grid-template-columns: 1fr;
  }
  .split {
    grid-template-columns: 1fr;
    height: auto;
  }
  .date-list {
    border-right: 0;
    border-bottom: 1px solid var(--line-2);
    display: flex;
    gap: 6px;
  }
  .date-item {
    width: auto;
    flex: none;
  }
  .ledger {
    max-height: 260px;
  }
  .hero h2 {
    font-size: 32px;
  }
}
</style>
