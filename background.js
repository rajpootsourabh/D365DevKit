// background.js — Fields on Forms Extension
// Uses the same approach as the reference console script:
// 1. Fetch all attributes from EntityDefinitions
// 2. Fetch ALL forms with formxml in one request
// 3. String-search each field name inside each formxml

const FORM_TYPE_MAP = {
  0:  "Dashboard",
  1:  "Appointment Book",
  2:  "Main",
  3:  "Mini Campaign BO",
  4:  "Preview",
  5:  "Mobile Express",
  6:  "Quick Create",
  7:  "Quick View",
  8:  "Mobile",
  9:  "Task Flow",
  10: "Interaction Center Dashboard",
  11: "Card"
};

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {

  // ── 1. Fetch all entity definitions ──
  if (request.action === "fetchEntities") {
    const url = `${request.baseUrl}/api/data/v9.2/EntityDefinitions?$select=LogicalName,DisplayName,EntitySetName`;
    fetch(url, { method: "GET", credentials: "include", headers: { Accept: "application/json" } })
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(data => sendResponse({ success: true, entities: data.value || [] }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  // ── 2. Main action: fetch all attributes + all forms, compute field usage ──
  if (request.action === "fetchFieldsWithFormUsage") {
    const { baseUrl, entityLogicalName } = request;

    async function run() {
      // Step A: all attributes (logical name + display name + type)
      const attrUrl = `${baseUrl}/api/data/v9.2/EntityDefinitions(LogicalName='${entityLogicalName}')/Attributes?$select=LogicalName,DisplayName,AttributeType`;
      const attrRes = await fetch(attrUrl, { credentials: "include", headers: { Accept: "application/json" } });
      if (!attrRes.ok) throw new Error(`Attributes fetch failed: HTTP ${attrRes.status}`);
      const attrData = await attrRes.json();
      const attributes = attrData.value || [];

      // Step B: all forms WITH formxml (same as reference script)
      const formsUrl = `${baseUrl}/api/data/v9.2/systemforms?$select=formid,name,type,formxml&$filter=objecttypecode eq '${entityLogicalName}'`;
      const formsRes = await fetch(formsUrl, { credentials: "include", headers: { Accept: "application/json" } });
      if (!formsRes.ok) throw new Error(`Forms fetch failed: HTTP ${formsRes.status}`);
      const formsData = await formsRes.json();
      const forms = formsData.value || [];

      // Step C: for each attribute, string-search its logicalName in each formxml
      // Matches the reference: form.formxml.toLowerCase().includes(`name="${logicalName.toLowerCase()}"`)
      const fields = attributes.map(attr => {
        const logicalName = attr.LogicalName;
        const displayName = attr.DisplayName?.UserLocalizedLabel?.Label || logicalName;
        const attrType    = attr.AttributeType || "Unknown";

        const usedOnForms = [];
        forms.forEach(form => {
          try {
            if (form.formxml && form.formxml.toLowerCase().includes(`name="${logicalName.toLowerCase()}"`)) {
              const typeName = FORM_TYPE_MAP[form.type] ?? `Type ${form.type}`;
              usedOnForms.push({
                formId:   form.formid,
                formName: form.name,
                formType: typeName,
                label:    `${form.name} (${typeName})`
              });
            }
          } catch (_) {}
        });

        return {
          logicalName,
          displayName,
          attrType,
          usedOnForms,
          usedOnFormCount: usedOnForms.length,
          isUsed: usedOnForms.length > 0
        };
      });

      // Build distinct form list for tabs (sorted by name)
      const formList = forms.map(f => ({
        formId:   f.formid,
        formName: f.name,
        formType: FORM_TYPE_MAP[f.type] ?? `Type ${f.type}`
      })).sort((a, b) => a.formName.localeCompare(b.formName));

      return { success: true, fields, forms: formList, totalAttributes: attributes.length };
    }

    run()
      .then(sendResponse)
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

});