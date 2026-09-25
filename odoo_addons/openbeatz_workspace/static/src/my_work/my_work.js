/** @odoo-module **/

import { Component, onWillStart, useState } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

export class OpenBeatzMyWork extends Component {
  static template = "openbeatz_workspace.MyWork";

  setup() {
    this.action = useService("action");
    this.orm = useService("orm");
    this.state = useState({ error: false, loading: true, summary: null });
    this.request = 0;
    onWillStart(() => this.refresh());
  }

  async refresh() {
    const request = ++this.request;
    this.state.loading = true;
    this.state.error = false;
    try {
      const summary = await this.orm.call(
        "openbeatz.workspace.my_work",
        "get_current_user_summary",
        []
      );
      if (request === this.request) this.state.summary = summary;
    } catch (_error) {
      if (request === this.request) {
        this.state.summary = null;
        this.state.error = true;
      }
    } finally {
      if (request === this.request) this.state.loading = false;
    }
  }

  openTask(task) {
    return this.action.doAction({
      type: "ir.actions.act_window",
      res_model: "project.task",
      res_id: task.id,
      views: [[false, "form"]]
    });
  }

  openProject(task) {
    return this.action.doAction({
      type: "ir.actions.act_window",
      res_model: "project.project",
      res_id: task.project.id,
      views: [[false, "form"]]
    });
  }
}

registry.category("actions").add("openbeatz_workspace.my_work", OpenBeatzMyWork);
