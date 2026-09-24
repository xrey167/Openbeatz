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
      assistantError: false,
      assistantResponse: null,
      assistantStatus: null,
      authorized: null,
      context: null,
      disconnectingProviderId: null,
      error: false,
      isAsking: false,
      isOpen: false,
      isLoading: true,
      prompt: ""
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

  providerConnectUrl(provider) {
    return `/openbeatz/ai/oauth/connect/${provider.id}`;
  }

  async disconnectProvider(provider) {
    if (this.state.disconnectingProviderId || !provider?.id) {
      return;
    }
    this.state.disconnectingProviderId = provider.id;
    this.state.assistantError = null;
    this.state.assistantResponse = null;
    try {
      const result = await this.orm.call("openbeatz.ai.oauth.dispatcher", "disconnect_provider", [
        provider.id
      ]);
      if (!result.disconnected) {
        this.state.assistantError =
          "The provider could not revoke this connection. It is still active; try again.";
        return;
      }
      await this.refreshAssistantStatus(this.state.context, this.contextRequest);
    } catch (error) {
      this.state.assistantError =
        "The provider could not revoke this connection. It is still active; try again.";
    } finally {
      this.state.disconnectingProviderId = null;
    }
  }

  async refreshAssistantStatus(context, request) {
    if (context?.capability !== "supported") {
      this.state.assistantStatus = null;
      return;
    }
    try {
      const status = await this.orm.call(
        "openbeatz.ai.oauth.dispatcher",
        "get_campaign_assistant_status",
        [context.campaign.id]
      );
      if (request === this.contextRequest) {
        this.state.assistantStatus = status;
      }
    } catch (error) {
      if (request === this.contextRequest) {
        this.state.assistantStatus = { unavailable: true };
      }
    }
  }

  async askAssistant() {
    const campaignId = this.state.context?.campaign?.id;
    if (!campaignId || !this.state.prompt.trim() || this.state.isAsking) {
      return;
    }
    this.state.isAsking = true;
    this.state.assistantError = null;
    this.state.assistantResponse = null;
    try {
      this.state.assistantResponse = await this.orm.call(
        "openbeatz.ai.oauth.dispatcher",
        "ask_campaign",
        [campaignId, this.state.prompt]
      );
    } catch (error) {
      this.state.assistantError = "No connected OAuth provider could complete this request.";
    } finally {
      this.state.isAsking = false;
    }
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
      this.refreshAssistantStatus(context, request);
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
