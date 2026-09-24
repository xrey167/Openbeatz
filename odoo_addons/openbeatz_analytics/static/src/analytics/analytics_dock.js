/** @odoo-module **/

import { Component, onWillStart, useState } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useBus, useService } from "@web/core/utils/hooks";

export class OpenBeatzAnalyticsDock extends Component {
  static template = "openbeatz_analytics.AnalyticsDock";

  setup() {
    this.actionService = useService("action");
    this.orm = useService("orm");
    this.state = useState({
      isOpen: false,
      isLoading: true,
      error: false,
      isAdmin: false,
      context: null,
      oidcStatus: null,
      liveResult: null,
      liveSource: false,
      liveError: false,
      isSavingReport: false,
      reportSaved: false,
      reportSaveError: false,
      snapshotSaving: false,
      snapshotSaved: false,
      snapshotError: false,
      detailsLoading: false,
      detailsError: false,
      detailsSource: false,
      detailsResource: "orders",
      detailRows: [],
      detailRecord: null,
      detailsTruncated: false,
      selectedMetric: "orders_count",
      selectedScope: "",
      analysisQuestion: "",
      analysisAsked: false,
      analysisError: false,
      tab: "overview"
    });
    this.contextRequest = 0;
    this.liveRequest = 0;
    this.detailsRequest = 0;
    onWillStart(() => this.refreshContext());
    useBus(this.env.bus, "ACTION_MANAGER:UI-UPDATED", () => this.refreshContext());
  }

  togglePanel() {
    this.state.isOpen = !this.state.isOpen;
  }

  selectTab(tab) {
    this.state.tab = tab;
  }

  openSavedReports() {
    this.state.isOpen = false;
    return this.actionService.doAction("openbeatz_analytics.action_openbeatz_analytics_reports");
  }

  async refreshContext() {
    const request = ++this.contextRequest;
    const controller = this.actionService.currentController;
    const action = controller?.action || {};
    const modelName = action.res_model || action.resModel || controller?.props?.resModel || false;
    const recordId = action.res_id || action.resId || controller?.props?.resId || false;
    this.state.isLoading = true;
    this.state.error = false;
    this.liveRequest += 1;
    this.detailsRequest += 1;
    this.state.liveSource = false;
    this.state.liveResult = null;
    this.state.liveError = false;
    this.state.reportSaved = false;
    this.state.reportSaveError = false;
    this.state.snapshotSaved = false;
    this.state.snapshotError = false;
    this.state.detailsLoading = false;
    this.state.detailsSource = false;
    this.state.detailRows = [];
    this.state.detailRecord = null;
    this.state.detailsTruncated = false;
    this.state.analysisAsked = false;
    this.state.analysisError = false;
    try {
      const context = await this.orm.call("openbeatz.analytics.workbench", "get_context", [
        modelName,
        recordId
      ]);
      const oidcStatus = await this.orm.call(
        "openbeatz.analytics.workbench",
        "get_oidc_status",
        []
      );
      if (request === this.contextRequest) {
        this.state.context = context;
        this.state.oidcStatus = oidcStatus;
        if (context.metrics.length) this.state.selectedMetric = context.metrics[0].metric;
        this.state.selectedScope = context.context.references.length
          ? `${context.context.references[0].source}:${context.context.references[0].externalId}`
          : "";
        this.state.isAdmin = true;
        this.state.liveResult = null;
        this.state.liveError = false;
      }
    } catch (_error) {
      if (request === this.contextRequest) this.state.error = true;
    } finally {
      if (request === this.contextRequest) this.state.isLoading = false;
    }
  }

  async loadLive(source, externalId) {
    if (!this.state.context || this.state.liveSource) return;
    const contextRequest = this.contextRequest;
    const liveRequest = ++this.liveRequest;
    this.state.liveSource = source;
    this.state.liveError = false;
    this.state.liveResult = null;
    this.state.reportSaved = false;
    try {
      const liveResult = await this.orm.call("openbeatz.analytics.workbench", "get_live_metrics", [
        this.state.context.context.model,
        this.state.context.context.recordId,
        source,
        externalId
      ]);
      if (contextRequest === this.contextRequest && liveRequest === this.liveRequest) {
        this.state.liveResult = liveResult;
      }
    } catch (_error) {
      if (contextRequest === this.contextRequest && liveRequest === this.liveRequest) {
        this.state.liveError = true;
      }
    } finally {
      if (contextRequest === this.contextRequest && liveRequest === this.liveRequest) {
        this.state.liveSource = false;
      }
    }
  }

  async syncSnapshot(source, externalId) {
    if (!this.state.context || this.state.snapshotSaving) return;
    this.state.snapshotSaving = true;
    this.state.snapshotSaved = false;
    this.state.snapshotError = false;
    try {
      await this.orm.call("openbeatz.analytics.workbench", "sync_live_snapshot", [
        this.state.context.context.model,
        this.state.context.context.recordId,
        source,
        externalId
      ]);
      await this.refreshContext();
      this.state.snapshotSaved = true;
    } catch (_error) {
      this.state.snapshotError = true;
    } finally {
      this.state.snapshotSaving = false;
    }
  }

  async loadDetails(source, externalId, resource = source === "get" ? "tickets" : "orders") {
    if (!this.state.context || this.state.detailsLoading) return;
    const contextRequest = this.contextRequest;
    const detailsRequest = ++this.detailsRequest;
    this.state.detailsLoading = true;
    this.state.detailsError = false;
    this.state.detailsSource = source;
    this.state.detailsResource = resource;
    this.state.detailRows = [];
    this.state.detailRecord = null;
    this.state.detailsTruncated = false;
    try {
      const result = await this.orm.call("openbeatz.analytics.workbench", "get_live_records", [
        this.state.context.context.model,
        this.state.context.context.recordId,
        source,
        externalId,
        50,
        resource
      ]);
      if (contextRequest === this.contextRequest && detailsRequest === this.detailsRequest) {
        this.state.detailRows = result.records;
        this.state.detailsTruncated = result.truncated;
      }
    } catch (_error) {
      if (contextRequest === this.contextRequest && detailsRequest === this.detailsRequest) {
        this.state.detailsError = true;
      }
    } finally {
      if (contextRequest === this.contextRequest && detailsRequest === this.detailsRequest) {
        this.state.detailsLoading = false;
      }
    }
  }

  async openDetail(record) {
    if (!this.state.oidcStatus?.canReadDetails || !record?.id || !this.state.detailsSource) return;
    this.state.detailRecord = null;
    this.state.detailsError = false;
    const contextRequest = this.contextRequest;
    const detailsRequest = ++this.detailsRequest;
    try {
      const result = await this.orm.call(
        "openbeatz.analytics.workbench",
        "get_live_record_detail",
        [
          this.state.context.context.model,
          this.state.context.context.recordId,
          this.state.detailsSource,
          this.state.context.context.references.find(
            (ref) => ref.source === this.state.detailsSource
          ).externalId,
          record.id,
          this.state.detailsResource
        ]
      );
      if (contextRequest === this.contextRequest && detailsRequest === this.detailsRequest) {
        this.state.detailRecord = result.record;
      }
    } catch (_error) {
      if (contextRequest === this.contextRequest && detailsRequest === this.detailsRequest) {
        this.state.detailsError = true;
      }
    }
  }

  selectMetric(event) {
    this.state.selectedMetric = event.target.value;
    this.state.analysisAsked = false;
  }

  selectScope(event) {
    this.state.selectedScope = event.target.value;
    this.state.analysisAsked = false;
  }

  askQuestion() {
    const question = this.state.analysisQuestion.trim().toLowerCase();
    const metricAliases = [
      ["cancellations_count", ["cancel", "refund"]],
      ["orders_count", ["order", "ticketpay", "tickets sold"]],
      ["transactions_count", ["transaction"]],
      ["currency_value_gross", ["revenue", "gross currency", "currency"]],
      ["credits_gross", ["credit"]]
    ];
    const match = metricAliases.find(([, terms]) => terms.some((term) => question.includes(term)));
    if (!question || !match) {
      this.state.analysisError = true;
      this.state.analysisAsked = false;
      return;
    }
    this.state.selectedMetric = match[0];
    this.state.analysisError = false;
    this.state.analysisAsked = true;
  }

  get metricAnalysis() {
    const series = (this.state.context?.metrics || [])
      .filter(
        (metric) =>
          metric.metric === this.state.selectedMetric &&
          `${metric.source}:${metric.scopeExternalId}` === this.state.selectedScope
      )
      .sort((left, right) => left.day.localeCompare(right.day));
    if (!series.length) return null;
    const latest = series[series.length - 1];
    const previous = series.length > 1 ? series[series.length - 2] : null;
    const chartSeries = series.slice(-14);
    const values = chartSeries.map((point) => point.value);
    const minimum = Math.min(...values);
    const span = Math.max(...values) - minimum || 1;
    const points = chartSeries
      .map((point, index) => {
        const x = chartSeries.length < 2 ? 50 : (index / (chartSeries.length - 1)) * 100;
        const y = 32 - ((point.value - minimum) / span) * 28;
        return `${x},${y}`;
      })
      .join(" ");
    return {
      latest,
      previous,
      delta: previous ? latest.value - previous.value : null,
      points,
      chartSeries
    };
  }

  async saveReport() {
    if (!this.state.liveResult || this.state.isSavingReport) return;
    this.state.isSavingReport = true;
    this.state.reportSaved = false;
    this.state.reportSaveError = false;
    try {
      await this.orm.call("openbeatz.analytics.workbench", "save_live_report", [
        this.state.liveResult,
        this.state.context.context.model,
        this.state.context.context.recordId
      ]);
      this.state.reportSaved = true;
    } catch (_error) {
      this.state.reportSaveError = true;
    } finally {
      this.state.isSavingReport = false;
    }
  }
}

registry
  .category("main_components")
  .add("openbeatz_analytics.AnalyticsDock", { Component: OpenBeatzAnalyticsDock });
