<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from "vue";
import Icon from "./Icon.vue";
import Chart from "./Chart.vue";
import ProductLogo from "./ProductLogo.vue";
const props = defineProps({
  request: { type: Function, required: true },
  catalog: { type: Array, default: () => [] },
});
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const selectedDate = ref(today),
  calendarMonth = ref(today.slice(0, 7)),
  packageFilter = ref(""),
  result = ref(null),
  loading = ref(false),
  error = ref(""),
  expandedMonth = ref("");
let sequence = 0,
  disposed = false;
const fmt = (n) => new Intl.NumberFormat("en-US").format(n ?? 0);
const shortPkg = (name) =>
  name
    .replace("ChatGPT Plus Shared ", "Shared ")
    .replace("ChatGPT Plus Personal", "Personal")
    .replace(" (New)", "");
const formatDate = (
  value,
  options = { day: "numeric", month: "short", year: "numeric" },
) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(
    new Date(value + "T00:00:00Z"),
  );
const monthLabel = (month) =>
  formatDate(month + "-01", { month: "short", year: "numeric" });
const statusLabels = {
  "no-date": "Date does not exist",
  "before-data": "No source data",
  "after-data": "No source data",
  future: "Future date",
  "in-progress": "Today · in progress",
  recorded: "",
};
const displayCount = (value) =>
  value === null || value === undefined ? "—" : fmt(value);
const columnPackages = computed(() => result.value?.packages.slice(0, 6) || []);
const chartPackages = computed(() => result.value?.packages.slice(0, 6) || []);
const colors = [
  "#145766",
  "#f26522",
  "#6d9b92",
  "#5b82aa",
  "#c89e61",
  "#a68bb2",
  "#c5cbd1",
];
const calendarCells = computed(() => {
  const start = new Date(calendarMonth.value + "-01T00:00:00Z");
  const offset = (start.getUTCDay() + 6) % 7,
    days = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0),
    ).getUTCDate();
  const count = Math.ceil((offset + days) / 7) * 7;
  const lookup = new Map(
    (result.value?.calendarMonth === calendarMonth.value
      ? result.value.calendar
      : []
    ).map((day) => [day.day, day]),
  );
  return Array.from({ length: count }, (_, i) => {
    const day = i - offset + 1;
    return day < 1 || day > days
      ? null
      : lookup.get(day) || {
          day,
          date: calendarMonth.value + "-" + String(day).padStart(2, "0"),
          total: null,
          status: "before-data",
        };
  });
});
const packageCount = (month, name) =>
  month.total === null
    ? null
    : month.packages.find((item) => item.name === name)?.count || 0;
async function load() {
  const id = ++sequence;
  loading.value = true;
  error.value = "";
  try {
    if (!/^20\d{2}-(?:0[1-9]|1[0-2])$/.test(calendarMonth.value)) {
      throw new Error("Select a valid calendar month.");
    }
    const query = new URLSearchParams({
      date: selectedDate.value,
      month: calendarMonth.value,
      ...(packageFilter.value ? { package: packageFilter.value } : {}),
    });
    const data = await props.request("/calendar-comparison?" + query);
    if (id !== sequence || disposed) return;
    result.value = data;
  } catch (e) {
    if (id === sequence && !disposed) error.value = e.message;
  } finally {
    if (id === sequence && !disposed) loading.value = false;
  }
}
function moveMonth(offset) {
  let date = new Date(calendarMonth.value + "-01T00:00:00Z");
  if (!Number.isFinite(+date))
    date = new Date(today.slice(0, 7) + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + offset);
  calendarMonth.value = date.toISOString().slice(0, 7);
}
function selectDate(day) {
  selectedDate.value = day.date;
  expandedMonth.value = "";
}
function selectToday() {
  calendarMonth.value = today.slice(0, 7);
  selectedDate.value = today;
  expandedMonth.value = "";
}
function toggleMonth(month) {
  expandedMonth.value = expandedMonth.value === month ? "" : month;
}
const seriesLegend = computed(() => [
  ...chartPackages.value.map((p, i) => ({ name: p.name, color: colors[i] })),
  ...(result.value?.packages.length > 6
    ? [{ name: "Other packages", color: colors[6] }]
    : []),
]);
const chartOption = computed(() => {
  const months = result.value?.months || [],
    packages = chartPackages.value;
  const chartSeries = packages.map((p, index) => ({
    name: p.name,
    type: "bar",
    stack: "orders",
    barMaxWidth: 48,
    itemStyle: { color: colors[index] },
    data: months.map((month) => packageCount(month, p.name)),
  }));
  if ((result.value?.packages.length || 0) > 6)
    chartSeries.push({
      name: "Other packages",
      type: "bar",
      stack: "orders",
      barMaxWidth: 48,
      itemStyle: { color: colors[6] },
      data: months.map((month) =>
        month.total === null
          ? null
          : month.total -
            packages.reduce(
              (sum, p) => sum + (packageCount(month, p.name) || 0),
              0,
            ),
      ),
    });
  chartSeries.push({
    name: "Total orders",
    type: "line",
    symbol: "circle",
    symbolSize: 1,
    showSymbol: true,
    itemStyle: { color: "transparent" },
    lineStyle: { opacity: 0 },
    data: months.map((month) => month.total),
    label: {
      show: true,
      position: "top",
      fontFamily: "Lato, Arial, sans-serif",
      fontSize: 12,
      color: "#4b5563",
      formatter: (p) => (p.value === null ? "" : fmt(p.value)),
    },
    silent: true,
  });
  return {
    animationDuration: 300,
    textStyle: {
      fontFamily: "Lato, Arial, sans-serif",
      fontSize: 12,
      color: "#7b8491",
    },
    grid: { left: 47, right: 18, top: 28, bottom: 35 },
    tooltip: {
      trigger: "axis",
      renderMode: "richText",
      backgroundColor: "#fff",
      borderColor: "#e5e7eb",
      padding: 12,
      formatter: (params) => {
        const month = months[params[0]?.dataIndex];
        if (!month) return "";
        if (month.total === null)
          return monthLabel(month.month) + "\n" + statusLabels[month.status];
        return (
          formatDate(month.date) +
          "\nTotal: " +
          fmt(month.total) +
          " orders\n" +
          month.packages
            .map(
              (p) =>
                shortPkg(p.name) +
                ": " +
                fmt(p.count) +
                " (renewal " +
                fmt(p.renewal) +
                ")",
            )
            .join("\n") +
          "\nRegular: " +
          fmt(month.regular) +
          " · Renewal: " +
          fmt(month.renewal) +
          " · Not recorded: " +
          fmt(month.unknown)
        );
      },
    },
    xAxis: {
      type: "category",
      data: months.map((m) => monthLabel(m.month)),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: "#e5e7eb" } },
      axisLabel: { hideOverlap: true, color: "#7b8491", fontSize: 11 },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      max: (value) => Math.max(5, Math.ceil(value.max * 1.17)),
      splitLine: { lineStyle: { color: "#edf0f3", type: "dashed" } },
      axisLabel: { color: "#8a919b", fontSize: 11 },
    },
    series: chartSeries,
  };
});
function exportReport() {
  if (!result.value?.months.length) return false;
  const names = result.value.packages.map((p) => p.name),
    cell = (value) =>
      '"' +
      String(value ?? "")
        .replace(/^[=+@\-\t\r]/, "'$&")
        .replace(/"/g, '""') +
      '"';
  const rows = [
    [
      "Month",
      "Date (Asia/Dhaka)",
      "Status",
      "Total orders",
      ...names,
      "Regular",
      "Renewal",
      "Price type not recorded",
    ],
    ...result.value.months.map((month) => [
      month.month,
      month.date,
      statusLabels[month.status] || "Recorded",
      month.total,
      ...names.map((name) => packageCount(month, name)),
      month.regular,
      month.renewal,
      month.unknown,
    ]),
  ];
  const blob = new Blob(
    ["\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n")],
    { type: "text/csv;charset=utf-8" },
  );
  const url = URL.createObjectURL(blob),
    anchor = document.createElement("a");
  anchor.href = url;
  anchor.download =
    "neonbytes-day-" + result.value.dayOfMonth + "-comparison.csv";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
watch([selectedDate, calendarMonth, packageFilter], load);
onMounted(load);
onBeforeUnmount(() => {
  disposed = true;
  sequence++;
});
defineExpose({ refresh: load, exportReport });
</script>

<template>
  <div class="calendar-comparison-page">
    <div class="calendar-page-toolbar">
      <p>Select a date to compare the same day across previous months.</p>
      <select aria-label="Calendar package filter" v-model="packageFilter">
        <option value="">All packages</option>
        <option v-for="p in catalog" :key="p.name" :value="p.name">
          {{ p.name }}{{ p.active === false ? " (Discontinued)" : "" }}
        </option>
      </select>
    </div>
    <div v-if="error" class="error-banner">
      <Icon name="TriangleAlert" :size="16" />{{ error
      }}<button @click="load">Try again</button>
    </div>
    <div class="calendar-comparison-layout" :aria-busy="loading">
      <aside class="panel date-calendar">
        <div class="date-calendar-heading">
          <button
            class="icon-button"
            aria-label="Previous calendar month"
            :disabled="calendarMonth <= '2000-01'"
            @click="moveMonth(-1)"
          >
            <Icon name="ChevronLeft" :size="18" /></button
          ><input
            type="month"
            aria-label="Calendar month"
            min="2000-01"
            :max="today.slice(0, 7)"
            v-model="calendarMonth"
          /><button
            class="icon-button"
            aria-label="Next calendar month"
            :disabled="calendarMonth >= today.slice(0, 7)"
            @click="moveMonth(1)"
          >
            <Icon name="ChevronRight" :size="18" />
          </button>
        </div>
        <div class="date-calendar-weekdays">
          <span
            v-for="day in ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']"
            :key="day"
            >{{ day }}</span
          >
        </div>
        <div class="date-calendar-grid">
          <template
            v-for="(day, index) in calendarCells"
            :key="day?.date || 'empty-' + index"
            ><button
              v-if="day"
              :class="[
                'date-calendar-day',
                {
                  selected: day.date === selectedDate,
                  today: day.date === today,
                  unavailable: day.total === null,
                },
              ]"
              :aria-label="
                formatDate(day.date) +
                ', ' +
                (day.total === null
                  ? statusLabels[day.status]
                  : fmt(day.total) + ' orders')
              "
              :aria-pressed="day.date === selectedDate"
              @click="selectDate(day)"
            >
              <strong>{{ day.day }}</strong
              ><small>{{ displayCount(day.total) }}</small></button
            ><span v-else class="date-calendar-blank"></span
          ></template>
        </div>
        <div class="date-calendar-key">
          <span><i></i>Order count</span
          ><button class="text-button" @click="selectToday">Today</button>
        </div>
        <div class="date-calendar-selection">
          <span>Selected date</span
          ><strong>{{
            formatDate(selectedDate, {
              weekday: "short",
              day: "numeric",
              month: "long",
              year: "numeric",
            })
          }}</strong>
        </div>
      </aside>
      <article class="panel same-date-chart-panel">
        <div class="panel-heading">
          <div>
            <h2>
              <span class="heading-icon"
                ><Icon name="CalendarRange" :size="17" /></span
              >Same-date monthly sales
            </h2>
            <p>
              Day {{ Number(selectedDate.slice(-2)) }} of each month ·
              Asia/Dhaka
            </p>
          </div>
          <span class="soft-badge">{{
            loading
              ? "Updating…"
              : (result?.summary.comparedMonths || 0) + " months"
          }}</span>
        </div>
        <div v-if="loading && !result" class="calendar-loading">
          <span class="loader"></span>Loading comparison…
        </div>
        <template v-else-if="result?.months.length"
          ><div class="same-date-legend">
            <span v-for="item in seriesLegend" :key="item.name"
              ><i :style="{ background: item.color }"></i
              >{{ shortPkg(item.name) }}</span
            >
          </div>
          <div class="same-date-chart-scroll">
            <Chart
              :option="chartOption"
              class="same-date-chart"
              :style="{
                minWidth: Math.max(440, result.months.length * 59) + 'px',
              }"
              :label="
                'Package sales on day ' +
                result.dayOfMonth +
                ' across previous months'
              "
            />
          </div>
          <div class="calendar-data-note">
            <Icon name="Info" :size="14" /><span
              >Source history: {{ formatDate(result.coverage.from) }} –
              {{ formatDate(result.coverage.to) }}.<template
                v-if="
                  result.months.some((month) => month.status === 'in-progress')
                "
              >
                Today's count may be incomplete.</template
              ></span
            >
          </div></template
        >
        <div v-else class="calendar-empty">
          <Icon name="CalendarDays" :size="28" /><strong
            >No comparison history for this date</strong
          >
          <p v-if="result?.coverage.from">
            The available records start on
            {{ formatDate(result.coverage.from) }}.
          </p>
          <p v-else>No sales records have been imported yet.</p>
        </div>
      </article>
    </div>
    <article
      v-if="result?.months.length"
      class="panel calendar-breakdown-panel"
    >
      <div class="panel-heading">
        <div>
          <h2>Monthly breakdown</h2>
          <p>
            Package totals and regular / renewal orders on day
            {{ result.dayOfMonth }}. Open a month for every package.
          </p>
        </div>
        <span class="soft-badge"
          >{{ fmt(result.summary.totalOrders) }} orders</span
        >
      </div>
      <div class="table-scroll">
        <table class="calendar-breakdown-table">
          <thead>
            <tr>
              <th>MONTH / DATE</th>
              <th>TOTAL</th>
              <th v-for="p in columnPackages" :key="p.name" :title="p.name">
                {{ shortPkg(p.name) }}
              </th>
              <th>REGULAR</th>
              <th>RENEWAL</th>
              <th>NOT RECORDED</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <template v-for="month in result.months" :key="month.month"
              ><tr
                :class="{
                  'calendar-selected-month':
                    month.month === selectedDate.slice(0, 7),
                }"
              >
                <td>
                  <button
                    class="calendar-month-row"
                    :disabled="month.total === null"
                    :aria-expanded="expandedMonth === month.month"
                    :aria-label="
                      'Package details for ' + monthLabel(month.month)
                    "
                    @click="toggleMonth(month.month)"
                  >
                    <strong>{{ monthLabel(month.month) }}</strong
                    ><small
                      >{{
                        month.date
                          ? formatDate(month.date)
                          : "No day " + result.dayOfMonth
                      }}<span v-if="statusLabels[month.status]">
                        · {{ statusLabels[month.status] }}</span
                      ></small
                    >
                  </button>
                </td>
                <td class="strong">{{ displayCount(month.total) }}</td>
                <td v-for="p in columnPackages" :key="p.name">
                  {{ displayCount(packageCount(month, p.name)) }}
                </td>
                <td>{{ displayCount(month.regular) }}</td>
                <td>
                  <span
                    :class="{ 'calendar-renewal-count': month.renewal > 0 }"
                    >{{ displayCount(month.renewal) }}</span
                  >
                </td>
                <td class="muted">{{ displayCount(month.unknown) }}</td>
                <td>
                  <button
                    class="icon-button"
                    :disabled="month.total === null"
                    :aria-label="
                      'Toggle package details for ' + monthLabel(month.month)
                    "
                    @click="toggleMonth(month.month)"
                  >
                    <Icon
                      :name="expandedMonth === month.month ? 'X' : 'Plus'"
                      :size="15"
                    />
                  </button>
                </td>
              </tr>
              <tr
                v-if="expandedMonth === month.month"
                class="calendar-detail-row"
              >
                <td :colspan="6 + columnPackages.length">
                  <div
                    v-if="month.packages.length"
                    class="calendar-package-details"
                  >
                    <div
                      v-for="p in month.packages"
                      :key="p.name"
                      class="calendar-package-detail"
                    >
                      <div>
                        <ProductLogo :name="p.name" :size="21" /><strong>{{
                          p.name
                        }}</strong>
                      </div>
                      <b
                        >{{ fmt(p.count) }}
                        {{ p.count === 1 ? "order" : "orders" }}</b
                      ><span
                        >Regular {{ fmt(p.regular) }} <i>·</i> Renewal
                        {{ fmt(p.renewal)
                        }}<template v-if="p.unknown">
                          <i>·</i> Not recorded {{ fmt(p.unknown) }}</template
                        ></span
                      >
                    </div>
                  </div>
                  <p v-else class="calendar-zero-note">
                    No orders were recorded on this date.
                  </p>
                </td>
              </tr></template
            >
          </tbody>
        </table>
      </div>
      <div class="table-footer">
        <span
          >Renewals are included in each package's total; they are not
          additional sales.</span
        ><span>— = date does not exist or source data is unavailable</span>
      </div>
    </article>
  </div>
</template>
