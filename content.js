// content.js — Fields on Forms Extension
// Runs on Dynamics 365 pages; provides Xrm-based form info when available.

console.log("Fields on Forms: content script loaded");

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getFormInfo") {
    getCurrentFormInfo().then(sendResponse);
    return true;
  }
});

async function getCurrentFormInfo() {
  try {
    if (typeof Xrm !== "undefined" && Xrm.Page?.ui) {
      const ctx    = Xrm.Page;
      const sel    = ctx.ui.formSelector;
      const cur    = sel.getCurrentItem();
      const attrs  = ctx.data.entity.attributes.get();
      const fields = [];

      for (const attr of attrs) {
        const ctrl = attr.getControl();
        if (ctrl?.getName?.() !== null) {
          fields.push({
            logicalName: attr.getName(),
            displayName: ctrl.getLabel?.() || attr.getName(),
            required:    attr.getRequiredLevel()?.value === "required",
            visible:     ctrl.getVisible?.() ?? true,
            type:        attr.getAttributeType(),
            value:       attr.getValue?.() ?? null,
          });
        }
      }

      return {
        success:        true,
        entityName:     ctx.data.entity.getEntityName(),
        entityId:       ctx.data.entity.getId(),
        currentForm:    { id: cur?.getId(), name: cur?.getLabel() },
        availableForms: sel.getItems().map(f => ({ id: f.getId(), name: f.getLabel() })),
        fields,
        totalFields:    fields.length,
      };
    }

    // DOM fallback
    const params = new URLSearchParams(window.location.search);
    const entityName = params.get("etc") || extractEntityFromUrl();
    const fieldEls   = document.querySelectorAll("[data-attribute-id],[data-field-name]");
    const fields     = [];
    fieldEls.forEach(el => {
      const name = el.getAttribute("data-attribute-id") || el.getAttribute("data-field-name");
      if (name) fields.push({ logicalName: name, displayName: name, required: false, visible: true, type: "unknown", value: null });
    });

    return { success: true, entityName: entityName || "Unknown", entityId: null, currentForm: { id: "default", name: "Current Form" }, availableForms: [], fields, totalFields: fields.length };

  } catch (err) {
    return { success: false, error: err.message, fields: [] };
  }
}

function extractEntityFromUrl() {
  const patterns = [/etc=(\d+)/, /EntityName=([^&]+)/, /\/(accounts?|contacts?|leads?|opportunities?)\//];
  for (const p of patterns) {
    const m = window.location.href.match(p);
    if (m) return m[1];
  }
  return null;
}