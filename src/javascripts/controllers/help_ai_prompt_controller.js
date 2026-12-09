import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static targets = ["ask", "panel", "thread", "input", "empty"];

  open(event) {
    event?.preventDefault();
    if (this.hasAskTarget) this.askTarget.hidden = true;
    if (this.hasPanelTarget) this.panelTarget.hidden = false;
    this.inputTarget?.focus();
  }

  submit(event) {
    if (event.type === "keydown" && (event.key !== "Enter" || event.shiftKey || event.isComposing)) return;
    if (event.type === "keydown") event.preventDefault();
    const question = this.hasInputTarget ? this.inputTarget.value.trim() : "";
    if (!question) {
      event.stopImmediatePropagation();
      if (this.hasEmptyTarget) this.emptyTarget.hidden = false;
      return;
    }
    if (this.hasEmptyTarget) this.emptyTarget.hidden = true;
    if (this.hasThreadTarget) this.threadTarget.hidden = false;
  }
}
