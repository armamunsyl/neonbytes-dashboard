<script setup>
import {
  ref,
  computed,
  nextTick,
  onMounted,
  onBeforeUnmount,
  watch,
} from "vue";
import Icon from "./components/Icon.vue";
import ProductLogo from "./components/ProductLogo.vue";
import Chart from "./components/Chart.vue";
import CalendarComparison from "./components/CalendarComparison.vue";
const nav = [
  { id: "overview", label: "Dashboard", icon: "LayoutDashboard" },
  { id: "calendar", label: "Calander comparisn", icon: "CalendarDays" },
  { id: "sales", label: "Sales & orders", icon: "ShoppingBag" },
  { id: "customers", label: "Customers", icon: "Users" },
  { id: "pricing", label: "Packages & pricing", icon: "Layers3" },
  { id: "integrations", label: "Integrations", icon: "Cable" },
];
const page = ref("overview"),
  mobileNav = ref(false),
  authenticated = ref(false),
  sessionReady = ref(false),
  sessionLocal = ref(false),
  password = ref(""),
  loginError = ref(""),
  loading = ref(true),
  error = ref(""),
  toast = ref(""),
  status = ref({}),
  data = ref(null),
  rows = ref([]),
  rowTotal = ref(0),
  rowPages = ref(1),
  rowPage = ref(1),
  query = ref(""),
  globalQuery = ref(""),
  selectedPackage = ref(""),
  prices = ref([]),
  saving = ref(false),
  customerDetail = ref(null),
  showOrder = ref(false),
  lookupBusy = ref(false),
  formExisting = ref(false),
  formError = ref("");
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const from = ref(today.slice(0, 7) + "-01"),
  to = ref(today),
  rangeMode = ref("month");
const appliedRangeMode = ref("month"),
  customRangeOpen = ref(false),
  draftFrom = ref(from.value),
  draftTo = ref(to.value),
  rangeError = ref(""),
  dateFilterElement = ref(null),
  customStartInput = ref(null);
const form = ref({
  phone: "",
  name: "",
  email: "",
  package: "",
  priceType: "regular",
  acquisition: "",
});
const fmt = (n) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n || 0);
const money = (n) => "৳" + fmt(n);
const date = (v, opts = { month: "short", day: "numeric", year: "numeric" }) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", ...opts }).format(
    new Date(v),
  );
const smallDate = (s) =>
  date(s + "T00:00:00+06:00", { month: "short", day: "numeric" });
const title = computed(
  () => nav.find((n) => n.id === page.value)?.label || "Overview",
);
const totals = computed(() => data.value?.totals || {});
const calendarView = ref(null);
const activePackages = computed(() =>
  prices.value.filter((p) => p.active !== false),
);
const growth = computed(() =>
  totals.value.previousOrders
    ? ((totals.value.orders - totals.value.previousOrders) /
        totals.value.previousOrders) *
      100
    : null,
);
const topPackages = computed(
  () => data.value?.packages.filter((p) => p.count > 0).slice(0, 5) || [],
);
const maxPackage = computed(() =>
  Math.max(...topPackages.value.map((p) => p.count), 1),
);
const palette = ["#145766", "#fa773f", "#6a9d91", "#e5b66d", "#adbcc1"];
const peak = computed(
  () => [...(data.value?.hours || [])].sort((a, b) => b.count - a.count)[0],
);
const hour = (h) =>
  h === 0 ? "12 AM" : h < 12 ? h + " AM" : h === 12 ? "12 PM" : h - 12 + " PM";
const initial = (name) =>
  String(name || "?")
    .split(" ")
    .filter(Boolean)
    .map((x) => x[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
const shortPkg = (name) =>
  name
    .replace("ChatGPT Plus Shared ", "Shared ")
    .replace("ChatGPT Plus Personal", "ChatGPT Personal")
    .replace(" (New)", "");
let eventSource,
  toastTimer,
  searchTimer,
  globalTimer,
  dashboardSequence = 0,
  recordsSequence = 0;
function showPackageComparison() {
  const section = document.getElementById("package-comparison");
  if (!section) return;
  section.open = true;
  section.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
    block: "start",
  });
}
function notify(message) {
  toast.value = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.value = ""), 4500);
}
async function api(url, opts = {}) {
  const res = await fetch("/api" + url, {
    ...opts,
    headers: { "Content-Type": "application/json", ...opts.headers },
  });
  if (res.status === 401) {
    authenticated.value = false;
    throw new Error("Please sign in to continue.");
  }
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || "Unable to load data.");
  return body;
}
const params = computed(() =>
  new URLSearchParams({
    from: from.value,
    to: to.value,
    ...(selectedPackage.value ? { package: selectedPackage.value } : {}),
  }).toString(),
);
async function loadDashboard() {
  const id = ++dashboardSequence;
  loading.value = true;
  error.value = "";
  try {
    const results = await Promise.all([
      api("/analytics?" + params.value),
      api("/status"),
    ]);
    if (id !== dashboardSequence) return;
    data.value = results[0];
    status.value = results[1];
  } catch (e) {
    if (id === dashboardSequence) error.value = e.message;
  } finally {
    if (id === dashboardSequence) loading.value = false;
  }
}
async function loadRows() {
  const id = ++recordsSequence;
  if (!["customers", "sales"].includes(page.value)) return;
  try {
    const p = new URLSearchParams({
      q: query.value,
      page: String(rowPage.value),
    });
    if (page.value === "sales") {
      p.set("from", from.value);
      p.set("to", to.value);
      if (selectedPackage.value) p.set("package", selectedPackage.value);
    }
    const r = await api(
      "/" + (page.value === "sales" ? "orders" : "customers") + "?" + p,
    );
    if (id !== recordsSequence) return;
    rows.value = r.rows;
    rowTotal.value = r.total;
    rowPages.value = r.pages;
  } catch (e) {
    if (id === recordsSequence) notify(e.message);
  }
}
async function loadPrices() {
  try {
    prices.value = await api("/prices");
  } catch (e) {
    notify(e.message);
  }
}
async function refresh() {
  if (page.value === "calendar") {
    await Promise.all([
      calendarView.value?.refresh(),
      api("/status").then((value) => (status.value = value)),
    ]);
    return;
  }
  await loadDashboard();
  await loadRows();
}
async function start() {
  await Promise.all([loadDashboard(), loadPrices()]);
  eventSource?.close();
  eventSource = new EventSource("/api/events");
  eventSource.addEventListener("update", async (event) => {
    await refresh();
    if (["pricing", "calendar"].includes(page.value)) await loadPrices();
    if (JSON.parse(event.data).type !== "sync") notify("Your workspace is up to date");
  });
}
async function login() {
  try {
    loginError.value = "";
    await api("/login", {
      method: "POST",
      body: JSON.stringify({ password: password.value }),
    });
    authenticated.value = true;
    password.value = "";
    await start();
  } catch (e) {
    loginError.value = e.message;
  }
}
watch(page, async () => {
  cancelCustomRange();
  query.value = "";
  rowPage.value = 1;
  rows.value = [];
  mobileNav.value = false;
  await loadRows();
  if (["pricing", "calendar"].includes(page.value)) await loadPrices();
});
watch([from, to, selectedPackage], async () => {
  if (authenticated.value) {
    rowPage.value = 1;
    await refresh();
  }
});
watch(rowPage, loadRows);
watch(query, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    rowPage.value = 1;
    loadRows();
  }, 250);
});
watch(globalQuery, (v) => {
  clearTimeout(globalTimer);
  globalTimer = setTimeout(() => {
    if (v.trim()) {
      page.value = "customers";
      setTimeout(() => (query.value = v), 0);
    }
  }, 300);
});
function openCustomRange() {
  draftFrom.value = from.value;
  draftTo.value = to.value;
  rangeError.value = "";
  rangeMode.value = "custom";
  customRangeOpen.value = true;
  nextTick(() => customStartInput.value?.focus());
}
function cancelCustomRange() {
  if (!customRangeOpen.value) return;
  customRangeOpen.value = false;
  rangeError.value = "";
  rangeMode.value = appliedRangeMode.value;
}
function applyCustomRange() {
  const valid = (value) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(+new Date(value + "T00:00:00Z")) &&
    new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
  if (!valid(draftFrom.value) || !valid(draftTo.value)) {
    rangeError.value = "Select both a valid start date and end date.";
    return;
  }
  if (draftFrom.value > draftTo.value) {
    rangeError.value = "End date must be on or after start date.";
    return;
  }
  if (
    (+new Date(draftTo.value) - +new Date(draftFrom.value)) / 86400000 >
    366
  ) {
    rangeError.value = "Choose a range of up to 367 days.";
    return;
  }
  from.value = draftFrom.value;
  to.value = draftTo.value;
  rangeMode.value = "custom";
  appliedRangeMode.value = "custom";
  customRangeOpen.value = false;
  rangeError.value = "";
}
function handleDateFilterOutside(event) {
  if (customRangeOpen.value && !dateFilterElement.value?.contains(event.target))
    cancelCustomRange();
}
function changeRange() {
  if (rangeMode.value === "custom") {
    openCustomRange();
    return;
  }
  customRangeOpen.value = false;
  rangeError.value = "";
  const currentDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const now = new Date(currentDay + "T00:00:00Z");
  if (rangeMode.value === "today" || rangeMode.value === "yesterday") {
    if (rangeMode.value === "yesterday") now.setUTCDate(now.getUTCDate() - 1);
    from.value = now.toISOString().slice(0, 10);
    to.value = from.value;
  } else if (rangeMode.value === "month") {
    from.value = currentDay.slice(0, 7) + "-01";
    to.value = currentDay;
  } else if (rangeMode.value === "lastMonth") {
    now.setUTCDate(0);
    to.value = now.toISOString().slice(0, 10);
    from.value = to.value.slice(0, 7) + "-01";
  } else if (rangeMode.value === "week") {
    to.value = currentDay;
    now.setUTCDate(now.getUTCDate() - 6);
    from.value = now.toISOString().slice(0, 10);
  } else if (rangeMode.value === "all") {
    from.value = data.value?.range.min || currentDay;
    to.value = data.value?.range.max || currentDay;
  }
  appliedRangeMode.value = rangeMode.value;
  draftFrom.value = from.value;
  draftTo.value = to.value;
}
async function savePrices() {
  saving.value = true;
  try {
    await api("/prices", {
      method: "PUT",
      body: JSON.stringify({
        prices: prices.value.map((p) => ({
          name: p.name,
          regular:
            p.regular === "" || p.regular == null ? null : Number(p.regular),
          renewal:
            p.renewal === "" || p.renewal == null ? null : Number(p.renewal),
        })),
      }),
    });
    notify("Package prices saved successfully");
    await loadDashboard();
  } catch (e) {
    notify(e.message);
  } finally {
    saving.value = false;
  }
}
async function openCustomer(phone) {
  try {
    customerDetail.value = await api("/customers/" + encodeURIComponent(phone));
  } catch (e) {
    notify(e.message);
  }
}
function newOrder() {
  form.value = {
    phone: "",
    name: "",
    email: "",
    package: "",
    priceType: "regular",
    acquisition: "",
  };
  formExisting.value = false;
  formError.value = "";
  showOrder.value = true;
}
async function lookup() {
  if (form.value.phone.replace(/\D/g, "").length < 10) return;
  lookupBusy.value = true;
  formError.value = "";
  try {
    const r = await api("/customers/" + encodeURIComponent(form.value.phone));
    formExisting.value = !!r.customer;
    if (r.customer) {
      form.value.name =
        r.customer.name === "Unnamed customer" ? "" : r.customer.name;
      form.value.email = r.customer.email;
      form.value.priceType = "renewal";
      notify("Returning customer found. Details filled in.");
    }
  } catch (e) {
    formError.value = e.message;
  } finally {
    lookupBusy.value = false;
  }
}
watch(
  () => form.value.phone,
  () => {
    if (formExisting.value) {
      formExisting.value = false;
      form.value.name = "";
      form.value.email = "";
      form.value.priceType = "regular";
    }
  },
);
async function submitOrder() {
  saving.value = true;
  formError.value = "";
  try {
    await api("/orders", { method: "POST", body: JSON.stringify(form.value) });
    showOrder.value = false;
    notify("Order saved. Your dashboard has been updated.");
    await refresh();
  } catch (e) {
    formError.value = e.message;
  } finally {
    saving.value = false;
  }
}
function exportSales() {
  if (page.value === "calendar") {
    notify(
      calendarView.value?.exportReport()
        ? "Calendar comparison exported"
        : "No comparison data to export",
    );
    return;
  }
  window.location.href =
    "/api/orders?" +
    params.value +
    "&export=csv" +
    (page.value === "sales" ? "&q=" + encodeURIComponent(query.value) : "");
  notify("Preparing your sales export");
}
function downloadScript() {
  window.location.href = "/google-apps-script.gs";
}
const baseChart = {
  textStyle: {
    fontFamily: "Lato, Arial, sans-serif",
    color: "#6b7280",
    fontSize: 12,
  },
  tooltip: {
    trigger: "axis",
    renderMode: "richText",
    backgroundColor: "#fff",
    borderColor: "#e9edf0",
    padding: 12,
  },
  animationDuration: 500,
};
const trendOption = computed(() => ({
  ...baseChart,
  grid: { left: 45, right: 20, top: 18, bottom: 36 },
  xAxis: {
    type: "category",
    boundaryGap: false,
    data: data.value?.trend.map((d) => smallDate(d.date)) || [],
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: {
      hideOverlap: true,
      interval: Math.max(
        0,
        Math.floor((data.value?.trend.length || 0) / 7) - 1,
      ),
      margin: 14,
    },
  },
  yAxis: {
    type: "value",
    minInterval: 1,
    splitLine: { lineStyle: { color: "#f0f2f4", type: "dashed" } },
    axisLabel: { margin: 15 },
  },
  series: [
    {
      name: "Selected period",
      type: "line",
      smooth: false,
      data: data.value?.trend.map((d) => d.orders),
      showSymbol: false,
      lineStyle: { color: "#f97a43", width: 1.8 },
      itemStyle: { color: "#f97a43" },
      areaStyle: {
        color: {
          type: "linear",
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: "rgba(250,119,63,.26)" },
            { offset: 1, color: "rgba(250,119,63,0)" },
          ],
        },
      },
    },
    {
      name: "Previous month",
      type: "line",
      smooth: false,
      data: data.value?.trend.map((d) => d.previous),
      showSymbol: false,
      lineStyle: { color: "#b9c7cc", width: 1.8, type: "dashed" },
      itemStyle: { color: "#b9c7cc" },
    },
  ],
}));
const customerOption = computed(() => ({
  ...baseChart,
  tooltip: { trigger: "item", renderMode: "richText" },
  series: [
    {
      type: "pie",
      radius: ["68%", "87%"],
      center: ["50%", "50%"],
      avoidLabelOverlap: true,
      padAngle: 1,
      itemStyle: { borderRadius: 0 },
      label: { show: false },
      data: [
        {
          name: "Repeat customers",
          value: totals.value.repeatCustomers,
          itemStyle: { color: "#145766" },
        },
        {
          name: "Other customers",
          value:
            (totals.value.customers || 0) - (totals.value.repeatCustomers || 0),
          itemStyle: { color: "#fa773f" },
        },
      ],
    },
  ],
}));
const hourOption = computed(() => ({
  ...baseChart,
  grid: { left: 40, right: 12, top: 20, bottom: 30 },
  xAxis: {
    type: "category",
    data: Array.from({ length: 24 }, (_, h) => hour(h)),
    axisTick: { show: false },
    axisLine: { show: false },
    axisLabel: { hideOverlap: true, interval: 2 },
  },
  yAxis: {
    type: "value",
    minInterval: 1,
    splitLine: { lineStyle: { color: "#f0f2f4", type: "dashed" } },
  },
  series: [
    {
      type: "bar",
      barMaxWidth: 20,
      data: data.value?.hours.map((h) => ({
        value: h.count,
        itemStyle: {
          color: h.hour === peak.value?.hour ? "#fa773f" : "#145766",
          borderRadius: [4, 4, 0, 0],
        },
      })),
    },
  ],
}));
const heatOption = computed(() => ({
  ...baseChart,
  tooltip: {
    position: "top",
    renderMode: "richText",
    formatter: (p) =>
      `${["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][p.value[1]]}, ${hour(p.value[0])}\n${p.value[2]} orders`,
  },
  grid: { left: 45, right: 8, top: 8, bottom: 28 },
  xAxis: {
    type: "category",
    data: Array.from({ length: 24 }, (_, h) => hour(h)),
    splitArea: { show: false },
    axisTick: { show: false },
    axisLine: { show: false },
    axisLabel: { hideOverlap: true, interval: 3 },
  },
  yAxis: {
    type: "category",
    data: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    axisTick: { show: false },
    axisLine: { show: false },
    inverse: true,
  },
  visualMap: {
    show: false,
    min: 0,
    max: Math.max(...(data.value?.heatmap.map((h) => h.count) || [1]), 1),
    inRange: { color: ["#f2f4f5", "#ffdfcd", "#f9b18a", "#fa773f", "#b44a21"] },
  },
  series: [
    {
      type: "heatmap",
      data: data.value?.heatmap.map((h) => [h.hour, h.day, h.count]),
      itemStyle: { borderWidth: 4, borderColor: "#fff", borderRadius: 5 },
      emphasis: { itemStyle: { borderColor: "#145766", borderWidth: 2 } },
    },
  ],
}));
const timeSlots = computed(() =>
  Array.from({ length: 8 }, (_, i) => ({
    start: i * 3,
    count: (data.value?.hours || [])
      .slice(i * 3, i * 3 + 3)
      .reduce((n, h) => n + h.count, 0),
  })),
);
const maxSlot = computed(() =>
  Math.max(...timeSlots.value.map((s) => s.count), 1),
);
const customerSparkBars = computed(() => {
  const counts = data.value?.trend.slice(-8).map((d) => d.orders) || [];
  const max = Math.max(...counts, 1);
  return counts.map((v) => Math.max(8, (v / max) * 100));
});
async function logout() {
  await api("/logout", { method: "POST", body: "{}" });
  eventSource?.close();
  authenticated.value = false;
}
const sparkPoints = computed(() => {
  const arr = data.value?.trend.map((d) => d.orders) || [0];
  const max = Math.max(...arr, 1);
  return arr
    .map(
      (n, i) => `${(i / (arr.length - 1 || 1)) * 100},${35 - (n / max) * 30}`,
    )
    .join(" ");
});
onMounted(async () => {
  try {
    const s = await api("/session");
    authenticated.value = s.authenticated;
    sessionLocal.value = s.local;
    if (s.authenticated) await start();
  } catch (e) {
    error.value = e.message;
  } finally {
    sessionReady.value = true;
  }
});
function handleEscape(e) {
  if (e.key === "Escape") {
    cancelCustomRange();
    showOrder.value = false;
    customerDetail.value = null;
    mobileNav.value = false;
  }
}
onMounted(() => {
  window.addEventListener("keydown", handleEscape);
  document.addEventListener("pointerdown", handleDateFilterOutside);
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleEscape);
  document.removeEventListener("pointerdown", handleDateFilterOutside);
});
onBeforeUnmount(() => {
  eventSource?.close();
  clearTimeout(searchTimer);
  clearTimeout(globalTimer);
  clearTimeout(toastTimer);
});
</script>

<template>
  <div v-if="!sessionReady" class="boot">
    <span class="brand-mark">N<span></span></span>
    <p>Opening your workspace…</p>
  </div>
  <div v-else-if="!authenticated" class="login-screen">
    <form class="login-card" @submit.prevent="login">
      <div class="brand">
        <span class="brand-mark">N<span></span></span
        ><strong>neon<span>bytes</span></strong>
      </div>
      <h1>Welcome back.</h1>
      <p>Sign in to your business workspace.</p>
      <label
        >Workspace password<input
          type="password"
          v-model="password"
          autocomplete="current-password"
          required
      /></label>
      <p v-if="loginError" class="form-error">{{ loginError }}</p>
      <button class="btn primary" type="submit">
        Sign in <Icon name="ArrowRight" :size="16" />
      </button>
    </form>
  </div>
  <div v-else class="app-shell">
    <div v-if="mobileNav" class="nav-overlay" @click="mobileNav = false"></div>
    <aside class="sidebar" :class="{ open: mobileNav }">
      <a
        class="brand"
        href="#"
        @click.prevent="
          page = 'overview';
          mobileNav = false;
        "
        ><span class="brand-mark">N<span></span></span
        ><strong>Neon<span>Bytes</span></strong></a
      >
      <div class="nav-caption">MAIN MENU</div>
      <nav>
        <button
          v-for="item in nav"
          :key="item.id"
          :class="['nav-item', { active: page === item.id }]"
          @click="
            page = item.id;
            mobileNav = false;
          "
        >
          <Icon :name="item.icon" /><span>{{ item.label }}</span
          ><span
            v-if="item.id === 'sales' && status.orders"
            class="nav-count"
            >{{ fmt(status.orders) }}</span
          ><span
            v-if="item.id === 'integrations'"
            class="tiny-dot"
            :class="{ orange: !status.lastSync }"
          ></span>
        </button>
      </nav>
      <div class="sidebar-bottom">
        <button class="nav-item" @click="page = 'integrations'">
          <Icon name="Settings2" /><span>Workspace settings</span>
        </button>
        <div class="sidebar-status">
          <span class="tiny-dot"></span
          ><span>{{ status.database || "Connecting to database" }}</span
          ><Icon name="ShieldCheck" :size="14" />
        </div>
      </div>
    </aside>
    <div class="main-shell">
      <main>
        <section class="page-heading">
          <div class="page-title-group">
            <button
              class="icon-button mobile-toggle"
              aria-label="Open navigation"
              @click="mobileNav = !mobileNav"
            >
              <Icon name="Menu" />
            </button>
            <h1>{{ title }}</h1>
          </div>
          <div class="heading-actions">
            <div class="global-search">
              <Icon name="Search" :size="16" /><input
                aria-label="Search customers"
                placeholder="Search customers"
                v-model="globalQuery"
              />
            </div>
            <button
              class="icon-button"
              title="Refresh dashboard"
              aria-label="Refresh workspace"
              @click="refresh"
            >
              <Icon name="RefreshCw" :size="18" />
            </button>
            <button class="btn" @click="exportSales">
              <Icon name="Download" :size="16" />Export report
            </button>
            <button class="btn primary" @click="newOrder">
              <Icon name="Plus" :size="17" />New order
            </button>
          </div>
        </section>
        <section
          v-if="
            !['pricing', 'integrations', 'customers', 'calendar'].includes(page)
          "
          ref="dateFilterElement"
          class="filterbar"
        >
          <div class="filterbar-left">
            <span class="live-label"
              ><span class="tiny-dot"></span>Live data</span
            ><span class="filter-divider"></span
            ><select
              aria-label="Date preset"
              v-model="rangeMode"
              @change="changeRange"
            >
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="month">This month</option>
              <option value="lastMonth">Last month</option>
              <option value="week">Last 7 days</option>
              <option value="all">All time</option>
              <option value="custom">Custom range</option>
            </select>
            <button
              class="date-range"
              type="button"
              aria-label="Choose custom date range"
              :aria-expanded="customRangeOpen"
              aria-controls="custom-range-dialog"
              @click="openCustomRange"
            >
              <Icon name="CalendarDays" :size="15" /><span>{{
                date(from + "T00:00:00+06:00", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })
              }}</span
              ><span>–</span
              ><span>{{
                date(to + "T00:00:00+06:00", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })
              }}</span>
            </button>
          </div>
          <select
            class="package-filter"
            aria-label="Filter by package"
            v-model="selectedPackage"
          >
            <option value="">All packages</option>
            <option v-for="p in prices" :key="p.name" :value="p.name">
              {{ p.name }}{{ p.active === false ? " (Discontinued)" : "" }}
            </option>
          </select>
          <form
            v-if="customRangeOpen"
            id="custom-range-dialog"
            class="custom-range-popover"
            role="dialog"
            aria-label="Custom date range"
            novalidate
            @submit.prevent="applyCustomRange"
          >
            <strong>Custom date range</strong>
            <div class="custom-range-inputs">
              <label
                >Start date<input
                  ref="customStartInput"
                  type="date"
                  aria-label="Start date"
                  v-model="draftFrom"
                  @input="rangeError = ''" /></label
              ><label
                >End date<input
                  type="date"
                  aria-label="End date"
                  v-model="draftTo"
                  @input="rangeError = ''"
              /></label>
            </div>
            <p v-if="rangeError" class="custom-range-error" role="alert">
              {{ rangeError }}
            </p>
            <div class="custom-range-footer">
              <small>Up to 367 days</small
              ><button type="button" class="btn" @click="cancelCustomRange">
                Cancel</button
              ><button type="submit" class="btn primary">Apply</button>
            </div>
          </form>
        </section>
        <div v-if="error && page !== 'calendar'" class="error-banner">
          <Icon name="TriangleAlert" :size="18" />{{ error
          }}<button @click="refresh">Try again</button>
        </div>
        <div
          v-if="loading && !data && page !== 'calendar'"
          class="loading-state"
        >
          <span class="loader"></span>Loading dashboard…
        </div>
        <CalendarComparison
          v-if="page === 'calendar'"
          ref="calendarView"
          :request="api"
          :catalog="prices"
        />
        <template v-if="data && !error && page === 'overview'">
          <div class="kpi-grid">
            <article class="kpi-card">
              <div class="kpi-top">
                <span>Total orders</span
                ><span class="metric-icon orange-bg"
                  ><Icon name="ShoppingBag" :size="18"
                /></span>
              </div>
              <div class="kpi-value">
                {{ fmt(totals.orders)
                }}<svg viewBox="0 0 100 40" class="sparkline">
                  <polyline
                    :points="sparkPoints"
                    fill="none"
                    stroke="#fa773f"
                    stroke-width="2"
                    stroke-linejoin="round"
                  />
                </svg>
              </div>
              <div class="metric-foot">
                <span
                  v-if="growth !== null"
                  class="change"
                  :class="{ down: growth < 0 }"
                  ><Icon
                    :name="growth >= 0 ? 'TrendingUp' : 'TrendingDown'"
                    :size="12"
                  />{{ growth >= 0 ? "+" : "" }}{{ growth.toFixed(1) }}%</span
                ><span v-else class="neutral-badge">No previous sales</span
                ><small>vs. same dates last month</small>
              </div>
            </article>
            <article class="kpi-card">
              <div class="kpi-top">
                <span>Unique customers</span
                ><span class="metric-icon teal-bg"
                  ><Icon name="Users" :size="18"
                /></span>
              </div>
              <div class="kpi-value">
                {{ fmt(totals.customers)
                }}<span class="mini-bars"
                  ><i
                    v-for="(h, i) in customerSparkBars"
                    :key="i"
                    :style="{ height: h + '%' }"
                  ></i
                ></span>
              </div>
              <div class="metric-foot">
                <span class="change"
                  ><Icon name="UserPlus" :size="12" />{{
                    fmt(totals.newCustomers)
                  }}
                  new</span
                ><small>in selected period</small>
              </div>
            </article>
            <article class="kpi-card">
              <div class="kpi-top">
                <span>Returning customers</span
                ><span class="metric-icon violet-bg"
                  ><Icon name="Repeat2" :size="18"
                /></span>
              </div>
              <div class="kpi-value">
                {{ fmt(totals.repeatCustomers)
                }}<span class="kpi-unit"
                  >{{ (totals.repeatRate || 0).toFixed(1) }}%</span
                >
              </div>
              <div class="metric-foot">
                <span class="tiny-dot"></span
                ><small>Customers who purchased again</small>
              </div>
            </article>
            <article class="kpi-card revenue-card">
              <div class="kpi-top">
                <span>{{
                  totals.estimatedOrders
                    ? "Estimated revenue"
                    : totals.unpricedOrders
                      ? "Revenue"
                      : "Total revenue"
                }}</span
                ><span class="metric-icon sand-bg"
                  ><Icon name="Wallet" :size="18"
                /></span>
              </div>
              <div
                class="kpi-value"
                :class="{ 'unset-value': !totals.pricedOrders }"
              >
                {{ totals.pricedOrders ? money(totals.revenue) : "Not set yet"
                }}<span v-if="totals.pricedOrders" class="kpi-unit">BDT</span>
              </div>
              <div class="metric-foot">
                <button
                  v-if="totals.unpricedOrders"
                  class="inline-link"
                  @click="page = 'pricing'"
                >
                  {{
                    totals.pricedOrders
                      ? fmt(totals.unpricedOrders) + " unpriced orders"
                      : "Add package prices"
                  }}<Icon name="ArrowUpRight" :size="13" /></button
                ><small v-else>All orders priced · BDT</small>
              </div>
            </article>
          </div>
          <section class="package-summary" aria-label="Package sales summary">
            <div class="package-stat-grid">
              <div
                v-for="p in data.packages.slice(0, 6)"
                :key="p.name"
                class="package-stat"
              >
                <span :title="p.name"
                  ><ProductLogo :name="p.name" :size="18" />{{
                    shortPkg(p.name)
                  }}</span
                >
                <div>
                  <strong
                    >{{ fmt(p.count) }}
                    {{ p.count === 1 ? "order" : "orders" }}</strong
                  ><span
                    :class="['stat-change', { negative: p.count < p.previous }]"
                    >{{
                      p.previous
                        ? (((p.count - p.previous) / p.previous) * 100 >= 0
                            ? "+"
                            : "") +
                          (((p.count - p.previous) / p.previous) * 100).toFixed(
                            1,
                          ) +
                          "%"
                        : "—"
                    }}</span
                  >
                </div>
              </div>
            </div>
          </section>
          <div class="main-grid overview-grid">
            <article class="panel trend-panel">
              <div class="panel-heading">
                <div>
                  <h2>
                    <span class="heading-icon"
                      ><Icon name="ChartNoAxesCombined" :size="17" /></span
                    >Sales Trend Analysis
                  </h2>
                  <p>Daily order count compared with the previous month</p>
                </div>
                <span class="soft-badge">{{ fmt(totals.orders) }} orders</span>
              </div>
              <div class="hourly-summary">
                <div class="hourly-summary-heading">
                  <strong>Sales by Time of Day</strong
                  ><span>Asia/Dhaka · selected period</span>
                </div>
                <div class="hourly-cards">
                  <div
                    v-for="slot in timeSlots"
                    :key="slot.start"
                    class="hourly-card"
                  >
                    <div>
                      <span
                        >{{ hour(slot.start) }} –
                        {{ hour((slot.start + 3) % 24) }}</span
                      ><i
                        :class="{
                          peak: slot.count === maxSlot && slot.count > 0,
                        }"
                      ></i>
                    </div>
                    <strong
                      >{{ fmt(slot.count) }}
                      <small>{{
                        slot.count === 1 ? "order" : "orders"
                      }}</small></strong
                    >
                    <div class="hourly-progress">
                      <span
                        :style="{
                          width: (slot.count / (maxSlot || 1)) * 100 + '%',
                          background:
                            slot.count === maxSlot ? '#f26522' : '#17b26a',
                        }"
                      ></span>
                    </div>
                  </div>
                </div>
              </div>
              <div class="chart-legend">
                <span
                  ><i class="legend-dot orange"></i>{{ smallDate(from) }} –
                  {{ smallDate(to) }}</span
                ><span
                  ><i class="legend-line"></i>Previous month · same dates</span
                >
              </div>
              <Chart
                :option="trendOption"
                label="Daily orders compared with the same dates in the previous month"
                class="trend-chart"
              />
              <div class="panel-bottom">
                <Icon name="TrendingUp" :size="15" /><span
                  v-if="growth !== null"
                  >Sales are
                  <strong
                    >{{ Math.abs(growth).toFixed(1) }}%
                    {{ growth >= 0 ? "higher" : "lower" }}</strong
                  >
                  than the same period last month.</span
                ><span v-else
                  >Your daily sales activity in the selected period.</span
                ><span class="timezone">Asia/Dhaka</span>
              </div>
            </article>
            <article class="panel customer-panel">
              <div class="panel-heading">
                <div>
                  <h2>
                    <span class="heading-icon"
                      ><Icon name="UsersRound" :size="17" /></span
                    >Customer Distribution
                  </h2>
                  <p>New and returning customers</p>
                </div>
                <button
                  class="icon-button"
                  aria-label="View customers"
                  @click="page = 'customers'"
                >
                  <Icon name="ArrowUpRight" :size="17" />
                </button>
              </div>
              <div class="donut-wrap">
                <Chart
                  :option="customerOption"
                  label="Repeat and other customer distribution"
                />
                <div class="donut-label">
                  <strong>{{ fmt(totals.customers) }}</strong
                  ><span>Total customers</span>
                </div>
              </div>
              <div class="donut-legend">
                <div>
                  <span><i class="legend-dot teal"></i>Repeat customers</span
                  ><strong
                    >{{ fmt(totals.repeatCustomers) }}
                    <small
                      >{{ (totals.repeatRate || 0).toFixed(1) }}%</small
                    ></strong
                  >
                </div>
                <div>
                  <span><i class="legend-dot orange"></i>Other customers</span
                  ><strong
                    >{{ fmt(totals.customers - totals.repeatCustomers) }}
                    <small
                      >{{
                        totals.customers
                          ? (100 - totals.repeatRate).toFixed(1)
                          : "0.0"
                      }}%</small
                    ></strong
                  >
                </div>
              </div>
            </article>
            <article class="panel package-panel">
              <div class="panel-heading">
                <div>
                  <h2>
                    <span class="heading-icon"
                      ><Icon name="Layers3" :size="17" /></span
                    >Package Sales Overview
                  </h2>
                  <p>Orders by package in the selected period</p>
                </div>
                <button class="text-button" @click="showPackageComparison">
                  View all <Icon name="ArrowUpRight" :size="14" />
                </button>
              </div>
              <div class="package-bars">
                <div
                  v-for="(p, i) in topPackages"
                  :key="p.name"
                  class="package-column"
                >
                  <div class="package-track">
                    <div
                      class="package-fill"
                      :style="{
                        height: Math.max((p.count / maxPackage) * 100, 1) + '%',
                        background: i === 1 ? '#fa773f' : '#145766',
                      }"
                    >
                      <strong
                        :style="
                          p.count / maxPackage < 0.16
                            ? {
                                bottom:
                                  'calc(' +
                                  (p.count / maxPackage) * 100 +
                                  '% + 7px)',
                                color: '#555e6b',
                              }
                            : {}
                        "
                        >{{ fmt(p.count) }}</strong
                      >
                    </div>
                  </div>
                  <div class="package-axis-label" :title="p.name">
                    <ProductLogo :name="p.name" :size="20" />
                    {{ shortPkg(p.name) }}
                  </div>
                  <span class="package-share"
                    >{{
                      totals.orders
                        ? ((p.count / totals.orders) * 100).toFixed(1)
                        : 0
                    }}%</span
                  >
                </div>
                <p v-if="!topPackages.length" class="empty-inline">
                  No package sales in this period.
                </p>
              </div>
              <div class="panel-bottom">
                <Icon name="CalendarRange" :size="14" /><span
                  >Changes compared with the same dates in the previous
                  month.</span
                >
              </div>
            </article>
            <article class="panel source-panel">
              <div class="panel-heading">
                <div>
                  <h2>
                    <span class="heading-icon"
                      ><Icon name="Megaphone" :size="17" /></span
                    >Customer Acquisition
                  </h2>
                  <p>Orders by referral source</p>
                </div>
              </div>
              <div class="source-list">
                <div
                  v-for="(s, i) in data.sources"
                  :key="s.name"
                  class="source-item"
                >
                  <div class="source-head">
                    <span
                      ><span class="source-symbol" :class="'source-' + i"
                        ><Icon
                          :name="
                            i === 0
                              ? 'UsersRound'
                              : i === 1
                                ? 'MessagesSquare'
                                : 'CircleHelp'
                          "
                          :size="16" /></span
                      >{{
                        s.name === "ফেসবুক গ্রুপ"
                          ? "Facebook community"
                          : s.name === "পরিচিত একজনের থেকে"
                            ? "Word of mouth"
                            : s.name
                      }}</span
                    ><strong
                      >{{ fmt(s.value)
                      }}<small
                        >{{
                          totals.orders
                            ? ((s.value / totals.orders) * 100).toFixed(0)
                            : 0
                        }}%</small
                      ></strong
                    >
                  </div>
                  <div class="progress-track">
                    <div
                      :style="{
                        width: (s.value / (totals.orders || 1)) * 100 + '%',
                        background: palette[i % 5],
                      }"
                    ></div>
                  </div>
                </div>
                <p v-if="!data.sources.length" class="empty-inline">
                  No acquisition data in this period.
                </p>
              </div>
            </article>
          </div>
          <div class="analytics-grid">
            <article class="panel">
              <div class="panel-heading">
                <div>
                  <h2>
                    <span class="heading-icon"
                      ><Icon name="Clock3" :size="17" /></span
                    >Hourly Sales Distribution
                  </h2>
                  <p>Order count by hour · Asia/Dhaka</p>
                </div>
                <span v-if="peak?.count" class="soft-badge"
                  >Peak: {{ hour(peak.hour) }}</span
                >
              </div>
              <Chart
                :option="hourOption"
                class="hour-chart"
                id="hourly-sales"
                label="Order counts by hour of day"
              />
            </article>
            <article class="panel">
              <div class="panel-heading">
                <div>
                  <h2>
                    <span class="heading-icon"
                      ><Icon name="CalendarRange" :size="17" /></span
                    >Sales Activity by Weekday
                  </h2>
                  <p>Orders by weekday and hour · Asia/Dhaka</p>
                </div>
              </div>
              <Chart
                :option="heatOption"
                class="heat-chart"
                label="Sales activity heatmap by weekday and hour"
              />
              <div class="heat-legend">
                Less
                <i
                  v-for="c in [
                    '#f2f4f5',
                    '#ffdfcd',
                    '#f9b18a',
                    '#fa773f',
                    '#b44a21',
                  ]"
                  :key="c"
                  :style="{ background: c }"
                ></i>
                More
              </div>
            </article>
          </div>
          <details class="panel comparison-panel" id="package-comparison">
            <summary>
              <strong>Package comparison</strong
              ><span>All packages<Icon name="ChevronRight" :size="15" /></span>
            </summary>
            <div class="panel-heading">
              <div>
                <p>
                  {{ smallDate(from) }} – {{ smallDate(to) }} vs.
                  {{ smallDate(data.previous.from) }} –
                  {{ smallDate(data.previous.to) }}
                </p>
              </div>
            </div>
            <div class="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>PACKAGE</th>
                    <th>SELECTED PERIOD</th>
                    <th>PREVIOUS MONTH</th>
                    <th>CHANGE</th>
                    <th>SHARE OF SALES</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="p in data.packages" :key="p.name">
                    <td>
                      <span class="table-package"
                        ><ProductLogo :name="p.name" />{{ p.name }}</span
                      >
                    </td>
                    <td class="strong">{{ fmt(p.count) }}</td>
                    <td>{{ fmt(p.previous) }}</td>
                    <td>
                      <span
                        v-if="p.previous"
                        :class="['change', { down: p.count < p.previous }]"
                        >{{ p.count >= p.previous ? "+" : ""
                        }}{{
                          (((p.count - p.previous) / p.previous) * 100).toFixed(
                            1,
                          )
                        }}%</span
                      ><span v-else class="neutral-badge">{{
                        p.count ? "New activity" : "No sales"
                      }}</span>
                    </td>
                    <td>
                      {{
                        totals.orders
                          ? ((p.count / totals.orders) * 100).toFixed(1)
                          : 0
                      }}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
          <article class="panel recent-panel">
            <div class="panel-heading">
              <div>
                <h2>
                  <span class="heading-icon"
                    ><Icon name="ShoppingBag" :size="17" /></span
                  >Recent orders
                  <span class="count-badge">{{ fmt(totals.orders) }}</span>
                </h2>
                <p>Latest customer form submissions</p>
              </div>
              <button class="text-button" @click="page = 'sales'">
                View all orders <Icon name="ArrowUpRight" :size="14" />
              </button>
            </div>
            <div class="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>CUSTOMER</th>
                    <th>PACKAGE</th>
                    <th>ORDER DATE <Icon name="ArrowDown" :size="12" /></th>
                    <th>PRICE TYPE</th>
                    <th>SOURCE</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(o, i) in data.recent" :key="o._id">
                    <td>
                      <button
                        class="customer-cell"
                        @click="openCustomer(o.customerKey || o.phone)"
                      >
                        <span class="avatar" :class="'avatar-' + (i % 4)">{{
                          initial(o.name)
                        }}</span
                        ><span
                          ><strong>{{ o.name || "Unnamed customer" }}</strong
                          ><small>{{ o.email }}</small></span
                        >
                      </button>
                    </td>
                    <td>
                      <span class="table-package"
                        ><ProductLogo :name="o.package" />{{
                          shortPkg(o.package)
                        }}</span
                      >
                    </td>
                    <td>
                      {{ date(o.date, { month: "short", day: "numeric" })
                      }}<small class="cell-time">{{
                        date(o.date, {
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: true,
                        })
                      }}</small>
                    </td>
                    <td>
                      <span class="type-badge" :class="o.priceType"
                        ><i></i
                        >{{
                          o.priceType === "renewal"
                            ? "Renewal"
                            : o.priceType === "regular"
                              ? "Regular"
                              : "Not recorded"
                        }}</span
                      >
                    </td>
                    <td class="muted">
                      {{
                        o.source === "csv"
                          ? "Google Form"
                          : o.source === "google-form"
                            ? "Google Form"
                            : "Website"
                      }}
                    </td>
                    <td>
                      <button
                        class="icon-button"
                        aria-label="View customer history"
                        @click="openCustomer(o.customerKey || o.phone)"
                      >
                        <Icon name="ArrowUpRight" :size="16" />
                      </button>
                    </td>
                  </tr>
                  <tr v-if="!data.recent.length">
                    <td colspan="6" class="empty-table">
                      No orders in this period. Try another date range.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="table-footer">
              <span
                >Showing the {{ data.recent.length }} most recent orders</span
              ><span class="live-label"
                ><span class="tiny-dot"></span>Updates automatically</span
              >
            </div>
          </article>
        </template>
        <article
          v-if="['sales', 'customers'].includes(page)"
          class="panel records-panel"
        >
          <div class="panel-heading">
            <div>
              <h2>
                {{ page === "sales" ? "All orders" : "Customer records" }}
                <span class="count-badge">{{ fmt(rowTotal) }}</span>
              </h2>
              <p>
                {{
                  page === "sales"
                    ? "Form submissions in the selected date range"
                    : "Grouped by normalized phone number, with a complete purchase history"
                }}
              </p>
            </div>
            <div class="table-search">
              <Icon name="Search" :size="16" /><input
                v-model="query"
                :placeholder="
                  page === 'sales'
                    ? 'Search name, phone, email, package…'
                    : 'Search name, phone or email…'
                "
                aria-label="Search records"
              />
            </div>
          </div>
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>CUSTOMER</th>
                  <th>PHONE NUMBER</th>
                  <th>{{ page === "sales" ? "PACKAGE" : "TOTAL ORDERS" }}</th>
                  <th>
                    {{ page === "sales" ? "ORDER DATE" : "LAST PURCHASE" }}
                  </th>
                  <th>{{ page === "sales" ? "AMOUNT" : "RELATIONSHIP" }}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(r, i) in rows" :key="r._id || r.phone">
                  <td>
                    <button
                      class="customer-cell"
                      @click="openCustomer(r.customerKey || r.phone)"
                    >
                      <span class="avatar" :class="'avatar-' + (i % 4)">{{
                        initial(r.name)
                      }}</span
                      ><span
                        ><strong>{{ r.name || "Unnamed customer" }}</strong
                        ><small>{{ r.email }}</small></span
                      >
                    </button>
                  </td>
                  <td>
                    {{ r.phone
                    }}<span
                      v-if="r.phoneValid === false"
                      class="quality-badge"
                      title="Phone number needs review"
                      >Review</span
                    >
                  </td>
                  <td>
                    <span v-if="page === 'sales'" class="table-package"
                      ><ProductLogo :name="r.package" />{{
                        shortPkg(r.package)
                      }}</span
                    ><span v-else class="order-count"
                      >{{ r.orders }} <small>orders</small></span
                    >
                  </td>
                  <td>{{ date(r.date || r.lastOrder) }}</td>
                  <td
                    v-if="page === 'sales'"
                    :class="{ muted: r.amount === null }"
                  >
                    {{ r.amount === null ? "Price not set" : money(r.amount) }}
                  </td>
                  <td v-else>
                    <span
                      class="type-badge"
                      :class="r.orders > 1 ? 'renewal' : 'regular'"
                      ><i></i
                      >{{ r.orders > 1 ? "Returning" : "First purchase" }}</span
                    >
                  </td>
                  <td>
                    <button
                      class="icon-button"
                      aria-label="View purchase history"
                      @click="openCustomer(r.customerKey || r.phone)"
                    >
                      <Icon name="ArrowUpRight" :size="16" />
                    </button>
                  </td>
                </tr>
                <tr v-if="!rows.length">
                  <td colspan="6" class="empty-table">
                    <Icon name="SearchX" :size="25" />
                    <p>
                      No {{ page === "sales" ? "orders" : "customers" }} found.
                    </p>
                    <small>Try a different search or date range.</small>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="table-footer">
            <span
              >{{ rowTotal ? (rowPage - 1) * 12 + 1 : 0 }}–{{
                Math.min(rowPage * 12, rowTotal)
              }}
              of {{ fmt(rowTotal) }} results</span
            >
            <div class="pagination">
              <button class="btn" :disabled="rowPage <= 1" @click="rowPage--">
                <Icon name="ChevronLeft" :size="14" />Previous</button
              ><span>{{ rowPage }} / {{ rowPages || 1 }}</span
              ><button
                class="btn"
                :disabled="rowPage >= rowPages"
                @click="rowPage++"
              >
                Next<Icon name="ChevronRight" :size="14" />
              </button>
            </div>
          </div>
        </article>
        <template v-if="page === 'pricing'"
          ><div class="info-banner">
            <span class="info-icon"><Icon name="Info" :size="19" /></span>
            <div>
              <strong>Package Pricing</strong>
              <p>
                Set regular and renewal prices in BDT. Imported orders use these
                prices as estimates. Orders with an unknown price type stay
                unpriced. New website orders keep the price at the time of
                purchase.
              </p>
            </div>
          </div>
          <article class="panel">
            <div class="panel-heading">
              <div>
                <h2>
                  Package catalog
                  <span class="count-badge">{{ prices.length }}</span>
                </h2>
                <p>
                  Leave a price empty if it is not available. Zero means a free
                  package.
                </p>
              </div>
              <button
                class="btn primary"
                :disabled="saving"
                @click="savePrices"
              >
                <Icon name="Save" :size="16" />{{
                  saving ? "Saving…" : "Save prices"
                }}
              </button>
            </div>
            <div class="table-scroll">
              <table class="price-table">
                <thead>
                  <tr>
                    <th>PACKAGE NAME</th>
                    <th>REGULAR PRICE · BDT</th>
                    <th>RENEWAL PRICE · BDT</th>
                    <th>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="p in prices" :key="p.name">
                    <td>
                      <span class="table-package"
                        ><ProductLogo :name="p.name" />{{ p.name }}</span
                      >
                    </td>
                    <td>
                      <div class="price-input">
                        <span>৳</span
                        ><input
                          type="number"
                          min="0"
                          max="1000000"
                          step="0.01"
                          :aria-label="p.name + ' regular price'"
                          placeholder="Not set"
                          v-model="p.regular"
                        />
                      </div>
                    </td>
                    <td>
                      <div class="price-input">
                        <span>৳</span
                        ><input
                          type="number"
                          min="0"
                          max="1000000"
                          step="0.01"
                          :aria-label="p.name + ' renewal price'"
                          placeholder="Not set"
                          v-model="p.renewal"
                        />
                      </div>
                    </td>
                    <td>
                      <span
                        v-if="p.active === false"
                        class="type-badge discontinued"
                        ><i></i>Discontinued</span
                      >
                      <span
                        v-else
                        :class="[
                          'type-badge',
                          p.regular !== null &&
                          p.regular !== '' &&
                          p.renewal !== null &&
                          p.renewal !== ''
                            ? 'renewal'
                            : 'unknown',
                        ]"
                        ><i></i
                        >{{
                          p.regular !== null &&
                          p.regular !== "" &&
                          p.renewal !== null &&
                          p.renewal !== ""
                            ? "Prices configured"
                            : "Needs pricing"
                        }}</span
                      >
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </article></template
        >
        <template v-if="page === 'integrations'"
          ><div v-if="!sessionLocal" class="session-strip">
            <span
              ><Icon name="LockKeyhole" :size="15" /> Your workspace is password
              protected.</span
            ><button class="text-button" @click="logout">
              Sign out <Icon name="LogOut" :size="15" />
            </button>
          </div>
          <div class="integration-grid">
            <article class="panel integration-card">
              <div class="integration-logo mongo">
                <Icon name="Database" :size="28" />
              </div>
              <span class="connection-badge"
                ><span class="tiny-dot"></span>Connected</span
              >
              <h2>MongoDB</h2>
              <p>
                Sales records, customer details, and package prices are stored
                in MongoDB.
              </p>
              <dl>
                <div>
                  <dt>Connection</dt>
                  <dd>{{ status.database }}</dd>
                </div>
                <div>
                  <dt>Stored orders</dt>
                  <dd>{{ fmt(status.orders) }}</dd>
                </div>
                <div>
                  <dt>Timezone</dt>
                  <dd>Asia/Dhaka (UTC+06)</dd>
                </div>
              </dl>
              <p v-if="status.local" class="integration-hint">
                Local database is saved in data/mongo. Set MONGODB_URI to use
                your MongoDB Atlas database when deploying.
              </p>
            </article>
            <article class="panel integration-card">
              <div class="integration-logo google">
                <Icon name="FileSpreadsheet" :size="28" />
              </div>
              <span
                class="connection-badge"
                :class="{ pending: !status.lastSync }"
                ><span
                  class="tiny-dot"
                  :class="{ orange: !status.lastSync }"
                ></span
                >{{
                  status.lastSync
                    ? "Syncing"
                    : status.googleConfigured
                      ? "Awaiting first response"
                      : "Setup needed"
                }}</span
              >
              <h2>Google Forms</h2>
              <p>
                New form responses are saved as orders and update the dashboard
                automatically.
              </p>
              <dl>
                <div>
                  <dt>Last webhook received</dt>
                  <dd>
                    {{
                      status.lastSync
                        ? date(status.lastSync, {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "Not connected yet"
                    }}
                  </dd>
                </div>
                <div>
                  <dt>Duplicate protection</dt>
                  <dd>Enabled</dd>
                </div>
              </dl>
              <button class="btn" @click="downloadScript">
                <Icon name="Download" :size="16" />Download Apps Script
              </button>
            </article>
            <article class="panel integration-card">
              <div class="integration-logo telegram">
                <Icon name="Send" :size="28" />
              </div>
              <span class="connection-badge pending">Via Apps Script</span>
              <h2>Telegram bot</h2>
              <p>
                Keep your existing notifications, moderator masking, and /count
                command.
              </p>
              <div class="integration-hint">
                The supplied Apps Script sends your current Telegram messages
                and forwards the response to this dashboard. Bot tokens are
                stored in Script Properties.
              </div>
              <button class="text-button" @click="downloadScript">
                Get the updated script <Icon name="ArrowUpRight" :size="15" />
              </button>
            </article>
          </div>
          <article class="panel setup-panel">
            <div class="panel-heading">
              <div>
                <h2>
                  <span class="heading-icon"
                    ><Icon name="Workflow" :size="18" /></span
                  >Google Forms Connection Setup
                </h2>
                <p>
                  Your existing Google Sheet remains the source of form
                  responses.
                </p>
              </div>
            </div>
            <ol class="setup-steps">
              <li>
                <span>01</span>
                <div>
                  <strong>Deploy this dashboard with HTTPS</strong>
                  <p>
                    Configure MONGODB_URI, ADMIN_PASSWORD, and
                    GOOGLE_WEBHOOK_SECRET in your server environment. Use a
                    secret of at least 24 characters.
                  </p>
                </div>
              </li>
              <li>
                <span>02</span>
                <div>
                  <strong>Replace your Google Apps Script</strong>
                  <p>
                    Download the updated script. In your Google Sheet, open
                    Extensions → Apps Script and replace the code. It preserves
                    your Telegram behavior.
                  </p>
                </div>
              </li>
              <li>
                <span>03</span>
                <div>
                  <strong>Add Script Properties</strong>
                  <p>
                    In Project Settings → Script Properties, add
                    TELEGRAM_BOT_TOKEN, DASHBOARD_URL (your HTTPS website), and
                    DASHBOARD_WEBHOOK_SECRET (the same server secret).
                  </p>
                </div>
              </li>
              <li>
                <span>04</span>
                <div>
                  <strong>Run setupNeonBytesTriggers once</strong>
                  <p>
                    Authorize the script. It installs one form-submit trigger
                    and a five-minute retry trigger. Submit a real test form and
                    check the sync status here.
                  </p>
                </div>
              </li>
            </ol>
            <div class="setup-footer">
              <Icon name="ShieldCheck" :size="17" />Failed syncs are retried.
              Already imported responses are safely deduplicated.
            </div>
          </article>
          <article class="panel form-ready">
            <div class="integration-logo form-logo">
              <Icon name="ClipboardPenLine" :size="25" />
            </div>
            <div>
              <h2>Customer Order Form</h2>
              <p>
                Enter a returning customer's phone number to fill their details,
                then choose a package. This form is inside your private
                workspace.
              </p>
            </div>
            <button class="btn primary" @click="newOrder">
              Open order form <Icon name="ArrowRight" :size="16" />
            </button></article
        ></template>
        <footer class="page-footer">
          <span
            >© {{ new Date().getFullYear() }} NeonBytes. All rights
            reserved.</span
          ><span
            ><span class="tiny-dot"></span>All times in Asia/Dhaka<Icon
              name="ArrowUpRight"
              :size="12"
          /></span>
        </footer>
      </main>
    </div>
    <Transition name="toast"
      ><div v-if="toast" class="toast-message" role="status">
        <Icon name="CircleCheck" :size="18" />{{ toast }}
      </div></Transition
    >
    <div
      v-if="customerDetail"
      class="modal-overlay"
      @click.self="customerDetail = null"
    >
      <section
        class="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="customer-title"
      >
        <div class="drawer-top">
          <span class="eyebrow">CUSTOMER PROFILE</span
          ><button
            class="icon-button"
            aria-label="Close profile"
            @click="customerDetail = null"
          >
            <Icon name="X" />
          </button>
        </div>
        <template v-if="customerDetail.customer"
          ><div class="customer-profile">
            <span class="avatar large-avatar">{{
              initial(customerDetail.customer.name)
            }}</span>
            <h2 id="customer-title">{{ customerDetail.customer.name }}</h2>
            <p>{{ customerDetail.customer.phone }}</p>
            <p>{{ customerDetail.customer.email }}</p>
            <span class="type-badge renewal"
              >{{ customerDetail.customer.orders }} lifetime orders</span
            >
          </div>
          <div class="profile-meta">
            <div>
              <small>FIRST PURCHASE</small
              ><strong>{{ date(customerDetail.customer.firstOrder) }}</strong>
            </div>
            <div>
              <small>LATEST PURCHASE</small
              ><strong>{{ date(customerDetail.customer.lastOrder) }}</strong>
            </div>
          </div>
          <h3 class="history-title">
            Purchase history <span>{{ customerDetail.orders.length }}</span>
          </h3>
          <div class="history-list">
            <article v-for="o in customerDetail.orders" :key="o._id">
              <span class="history-dot"
                ><ProductLogo :name="o.package" :size="23"
              /></span>
              <div>
                <strong>{{ o.package }}</strong>
                <p>
                  {{
                    date(o.date, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: true,
                    })
                  }}
                </p>
                <span class="type-badge" :class="o.priceType">{{
                  o.priceType === "unknown"
                    ? "Price type not recorded"
                    : o.priceType
                }}</span>
              </div>
            </article>
          </div></template
        >
        <p v-else class="empty-table">No customer found.</p>
      </section>
    </div>
    <div v-if="showOrder" class="modal-overlay" @click.self="showOrder = false">
      <section
        class="order-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-title"
      >
        <div class="drawer-top">
          <span class="eyebrow">ORDER DETAILS</span
          ><button
            class="icon-button"
            aria-label="Close order form"
            @click="showOrder = false"
          >
            <Icon name="X" />
          </button>
        </div>
        <h2 id="order-title">New Order</h2>
        <p>Enter a phone number to look up an existing customer.</p>
        <form @submit.prevent="submitOrder">
          <label
            >Phone number <span>*</span>
            <div class="lookup-input">
              <input
                v-model="form.phone"
                type="tel"
                autocomplete="tel"
                required
                placeholder="01XXXXXXXXX"
                @blur="lookup"
              /><button type="button" :disabled="lookupBusy" @click="lookup">
                {{ lookupBusy ? "Looking up…" : "Find customer"
                }}<Icon name="Search" :size="15" />
              </button></div
          ></label>
          <div v-if="formExisting" class="returning-banner">
            <Icon name="CircleCheck" :size="16" />Existing customer found.
            Contact details have been filled in.
          </div>
          <div class="form-grid">
            <label
              >Customer name <span>*</span
              ><input
                v-model="form.name"
                autocomplete="name"
                required
                :readonly="formExisting"
                placeholder="Full name" /></label
            ><label
              >Email address <span>*</span
              ><input
                type="email"
                v-model="form.email"
                autocomplete="email"
                required
                :readonly="formExisting"
                placeholder="you@example.com"
            /></label>
          </div>
          <label
            >Choose a package <span>*</span
            ><select v-model="form.package" required>
              <option disabled value="">Select a package</option>
              <option v-for="p in activePackages" :key="p.name" :value="p.name">
                {{ p.name }}
              </option>
            </select></label
          >
          <div class="form-grid">
            <label
              >Price type<select v-model="form.priceType">
                <option value="regular">Regular price</option>
                <option value="renewal">Renewal price</option>
              </select></label
            ><label
              >How did they find you?<select v-model="form.acquisition">
                <option value="">Not recorded</option>
                <option value="ফেসবুক গ্রুপ">Facebook community</option>
                <option value="পরিচিত একজনের থেকে">Word of mouth</option>
                <option value="Website">Website</option>
              </select></label
            >
          </div>
          <p v-if="formError" class="form-error">{{ formError }}</p>
          <div class="form-bottom">
            <span
              ><Icon name="LockKeyhole" :size="14" />Private workspace
              form</span
            ><button class="btn primary" type="submit" :disabled="saving">
              {{ saving ? "Saving order…" : "Save order"
              }}<Icon name="ArrowRight" :size="16" />
            </button>
          </div>
        </form>
      </section>
    </div>
  </div>
</template>
