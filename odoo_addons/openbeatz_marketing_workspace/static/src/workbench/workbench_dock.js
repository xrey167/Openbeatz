/** @odoo-module **/

import { Component, onWillStart, useState } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useBus, useService } from "@web/core/utils/hooks";

/** Persistent, admin-only entry point for contextual OpenBeatz views. */
export class OpenBeatzWorkbenchDock extends Component {
  static template = "openbeatz_marketing_workspace.WorkbenchDock";

  setup() {
    this.actionService = useService("action");
    this.orm = useService("orm");
    this.state = useState({
      authorized: null,
      context: null,
      error: false,
      isOpen: false,
      isLoading: true
    });
    this.contextRequest = 0;

    onWillStart(() => this.refreshContext());
    useBus(this.env.bus, "ACTION_MANAGER:UI-UPDATED", () => this.refreshContext());
  }

  togglePanel() {
    this.state.isOpen = !this.state.isOpen;
    if (this.state.isOpen && this.state.error) {
      this.refreshContext();
    }
  }

  isAccessError(error) {
    const name = error?.data?.name || error?.cause?.data?.name;
    return name === "odoo.exceptions.AccessError" || name === "odoo.exceptions.AccessDenied";
  }

  async refreshContext() {
    const request = ++this.contextRequest;
    const controller = this.actionService.currentController;
    const action = controller?.action || {};
    const modelName = action.res_model || action.resModel || controller?.props?.resModel || false;
    const recordId = action.res_id || action.resId || controller?.props?.resId || false;

    this.state.isLoading = true;
    this.state.error = false;
    try {
      const context = await this.orm.call("openbeatz.marketing.workbench", "get_sidecar_context", [
        modelName,
        recordId
      ]);
      if (request !== this.contextRequest) {
        return;
      }
      this.state.context = context;
      this.state.authorized = true;
    } catch (error) {
      if (request !== this.contextRequest) {
        return;
      }
      this.state.authorized = !this.isAccessError(error);
      this.state.context = null;
      this.state.error = this.state.authorized;
    } finally {
      if (request === this.contextRequest) {
        this.state.isLoading = false;
      }
    }
  }
}

registry.category("main_components").add("openbeatz_marketing_workspace.WorkbenchDock", {
  Component: OpenBeatzWorkbenchDock
});
