// popup.js — Fields on Forms Extension
document.addEventListener("DOMContentLoaded", () => {

  // ── DOM refs ──
  const entityListDiv   = document.getElementById("entityList");
  const entitySearch    = document.getElementById("entitySearch");
  const emptyState      = document.getElementById("emptyState");
  const fieldsPanel     = document.getElementById("fieldsPanel");
  const entityTitle     = document.getElementById("entityTitle");
  const fieldCountBadge = document.getElementById("fieldCountBadge");
  const formTabBar      = document.getElementById("formTabBar");
  const fieldSearch     = document.getElementById("fieldSearch");
  const fieldsTableBody = document.getElementById("fieldsTableBody");
  const statusText      = document.getElementById("statusText");
  const baseUrlDisplay  = document.getElementById("baseUrlDisplay");
  const refreshBtn      = document.getElementById("refreshBtn");
  const exportBtn       = document.getElementById("exportBtn");
  const usedOnlyToggle  = document.getElementById("usedOnlyToggle");

  // ── State ──
  let allEntities    = [];
  let selectedEntity = null;
  let allFields      = [];   // full merged list from background
  let allFormsList   = [];   // [{formId, formName, formType}]
  let activeFormId   = "__all__";
  let showUsedOnly   = false;
  let baseUrl        = "";

  // ── Fullpage mode detection (must run before init) ──
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("fullpage") === "1") {
    document.body.classList.add("fullpage");
    document.title = "Fields on Forms — Full View";
  }

  // ── Init ──
  init();

  async function init() {
    baseUrl = await getBaseUrl();
    if (baseUrl) {
      baseUrlDisplay.textContent = baseUrl.replace(/^https?:\/\//, "").split(".")[0] + ".crm…";
      setStatus("Connected — loading entities…");
      loadEntities();
    } else {
      setStatus("⚠ Open a Dynamics 365 tab first");
      entityListDiv.innerHTML = stateHtml("⚠", "No D365 Tab Found",
        "Navigate to a Dynamics 365 / Power Apps page then reopen this extension.");
    }
  }

  refreshBtn.addEventListener("click", () => {
    allEntities = [];
    selectedEntity = null;
    emptyState.style.display = "flex";
    fieldsPanel.style.display = "none";
    entityListDiv.innerHTML = loadingHtml("Refreshing…");
    loadEntities();
  });

  // ── Pop-out: open full tab ──
  const popoutBtn = document.getElementById("popoutBtn");
  if (popoutBtn) {
    // If already in a full tab, hide the button
    if (document.body.classList.contains("fullpage")) {
      popoutBtn.style.display = "none";
    } else {
      popoutBtn.addEventListener("click", async () => {
        // Resolve baseUrl now (while we're still in popup context) and bake it into the URL
        const resolvedBase = await getBaseUrl();
        if (!resolvedBase) { setStatus("⚠ No D365 tab found — cannot open full view"); return; }
        const fullUrl = chrome.runtime.getURL("popup.html") + "?fullpage=1&base=" + encodeURIComponent(resolvedBase);
        chrome.tabs.create({ url: fullUrl });
      });
    }
  }


  function getBaseUrl() {
    return new Promise(resolve => {
      // In full-tab mode the "base" param carries the D365 origin — use it directly
      const fromParam = new URLSearchParams(window.location.search).get("base");
      if (fromParam) { resolve(decodeURIComponent(fromParam)); return; }

      // In popup mode query the active tab (the D365 page the user has open)
      chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
        // Filter out the extension page itself in case it's somehow active
        const d365 = tabs?.find(t => t.url && !t.url.startsWith("chrome-extension://") && !t.url.startsWith("chrome://"));
        const target = d365 || tabs?.[0];
        if (target?.url) {
          try { const u = new URL(target.url); resolve(`${u.protocol}//${u.hostname}`); }
          catch { resolve(null); }
        } else resolve(null);
      });
    });
  }

  // ── Load Entities ──
  function loadEntities() {
    chrome.runtime.sendMessage({ action: "fetchEntities", baseUrl }, res => {
      if (res?.success && res.entities?.length) {
        allEntities = res.entities.sort((a, b) => dispName(a).localeCompare(dispName(b)));
        setStatus(`${allEntities.length} entities loaded`);
        renderEntityList(allEntities);
      } else {
        entityListDiv.innerHTML = stateHtml("✕", "Failed to Load", res?.error || "Check permissions.");
        setStatus("Error loading entities");
      }
    });
  }

  function dispName(e) {
    return e.DisplayName?.UserLocalizedLabel?.Label || e.LogicalName;
  }

  function renderEntityList(entities) {
    entityListDiv.innerHTML = "";
    if (!entities.length) {
      entityListDiv.innerHTML = '<div style="padding:20px;color:var(--muted);font-size:11px;text-align:center">No matches</div>';
      return;
    }
    entities.forEach(entity => {
      const name = dispName(entity);
      const div  = document.createElement("div");
      div.className = "entity-item" + (selectedEntity?.LogicalName === entity.LogicalName ? " active" : "");
      div.innerHTML = `<div class="entity-item-name">${esc(name)}</div><div class="entity-item-logical">${esc(entity.LogicalName)}</div>`;
      div.addEventListener("click", () => selectEntity(entity, div));
      entityListDiv.appendChild(div);
    });
  }

  entitySearch.addEventListener("input", () => {
    const q = entitySearch.value.toLowerCase();
    renderEntityList(q ? allEntities.filter(e =>
      dispName(e).toLowerCase().includes(q) || e.LogicalName.toLowerCase().includes(q)
    ) : allEntities);
  });

  // ── Select Entity ──
  function selectEntity(entity, clickedEl) {
    selectedEntity = entity;
    allFields      = [];
    allFormsList   = [];
    activeFormId   = "__all__";

    document.querySelectorAll(".entity-item").forEach(el => el.classList.remove("active"));
    clickedEl?.classList.add("active");

    emptyState.style.display   = "none";
    fieldsPanel.style.display  = "flex";
    entityTitle.textContent    = dispName(entity);
    fieldCountBadge.textContent = "Loading…";
    formTabBar.innerHTML       = "";
    fieldsTableBody.innerHTML  = `<tr class="empty-row"><td colspan="5"><div class="spinner" style="margin:0 auto"></div></td></tr>`;
    setStatus(`Fetching attributes & forms for ${dispName(entity)}…`);

    chrome.runtime.sendMessage(
      { action: "fetchFieldsWithFormUsage", baseUrl, entityLogicalName: entity.LogicalName },
      res => {
        if (!res?.success) {
          fieldsTableBody.innerHTML = `<tr class="empty-row"><td colspan="5">❌ ${esc(res?.error || "Unknown error")}</td></tr>`;
          setStatus("Error loading fields");
          return;
        }
        allFields    = res.fields;
        allFormsList = res.forms;

        const usedCount = allFields.filter(f => f.isUsed).length;
        setStatus(`${allFields.length} attributes · ${usedCount} used on ${res.forms.length} forms`);
        fieldCountBadge.textContent = `${allFields.length} fields`;

        buildTabs();
        applyFilters();
      }
    );
  }

  // ── Form Tabs ──
  function buildTabs() {
    formTabBar.innerHTML = "";

    // "All" tab
    addTab("__all__", `All (${allFields.length})`);

    // One tab per form, showing how many fields are on it
    allFormsList.forEach(f => {
      const count = allFields.filter(field => field.usedOnForms.some(x => x.formId === f.formId)).length;
      addTab(f.formId, `${f.formName} · ${f.formType} (${count})`);
    });
  }

  function addTab(id, label) {
    const div = document.createElement("div");
    div.className = "tab" + (activeFormId === id ? " active" : "");
    div.textContent = label;
    div.addEventListener("click", () => {
      activeFormId = id;
      document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
      div.classList.add("active");
      applyFilters();
    });
    formTabBar.appendChild(div);
  }

  // ── Filters ──
  fieldSearch.addEventListener("input", applyFilters);

  if (usedOnlyToggle) {
    usedOnlyToggle.addEventListener("change", () => {
      showUsedOnly = usedOnlyToggle.checked;
      applyFilters();
    });
  }

  function applyFilters() {
    const q = fieldSearch.value.toLowerCase();
    let subset = allFields;

    // Filter by active form tab
    if (activeFormId !== "__all__") {
      subset = subset.filter(f => f.usedOnForms.some(x => x.formId === activeFormId));
    }

    // Filter by "used only" toggle
    if (showUsedOnly) {
      subset = subset.filter(f => f.isUsed);
    }

    // Filter by search
    if (q) {
      subset = subset.filter(f =>
        f.logicalName.toLowerCase().includes(q) ||
        f.displayName.toLowerCase().includes(q) ||
        f.attrType?.toLowerCase().includes(q)
      );
    }

    fieldCountBadge.textContent = `${subset.length} / ${allFields.length} fields`;
    renderTable(subset);
  }

  // ── Render Table ──
  function renderTable(fields) {
    if (!fields.length) {
      fieldsTableBody.innerHTML = `<tr class="empty-row"><td colspan="5">No fields match the current filter.</td></tr>`;
      return;
    }

    fieldsTableBody.innerHTML = "";
    fields.forEach(field => {
      const tr = document.createElement("tr");

      // Display name
      const tdDisp = document.createElement("td");
      tdDisp.className = "td-display";
      tdDisp.textContent = field.displayName;

      // Logical name (click to copy)
      const tdLog = document.createElement("td");
      tdLog.className = "td-logical";
      tdLog.textContent = field.logicalName;
      tdLog.title = "Click to copy";
      tdLog.addEventListener("click", () => {
        navigator.clipboard.writeText(field.logicalName).then(() => {
          const orig = tdLog.textContent;
          tdLog.textContent = "✓ copied";
          setTimeout(() => { tdLog.textContent = orig; }, 1200);
        });
      });

      // Type
      const tdType = document.createElement("td");
      tdType.innerHTML = `<span class="type-tag">${esc(field.attrType || "—")}</span>`;

      // Used?
      const tdUsed = document.createElement("td");
      tdUsed.innerHTML = field.isUsed
        ? `<span class="used-yes">Yes</span>`
        : `<span class="used-no">No</span>`;

      // Forms used on
      const tdForms = document.createElement("td");
      if (!field.usedOnForms.length) {
        tdForms.innerHTML = `<span style="color:var(--muted);font-size:11px">Not on any form</span>`;
      } else {
        const tags = field.usedOnForms.map((f, i) => {
          const cls = i === 0 ? "main" : i === 1 ? "secondary" : "";
          return `<span class="form-tag ${cls}" title="${esc(f.formName)}">${esc(f.label)}</span>`;
        }).join("");
        tdForms.innerHTML = `<div class="form-tags">${tags}</div>`;
      }

      tr.append(tdDisp, tdLog, tdType, tdUsed, tdForms);
      fieldsTableBody.appendChild(tr);
    });
  }

  // ── Export CSV ──
  exportBtn.addEventListener("click", () => {
    if (!allFields.length) return;

    let subset = allFields;
    if (activeFormId !== "__all__") subset = subset.filter(f => f.usedOnForms.some(x => x.formId === activeFormId));
    if (showUsedOnly) subset = subset.filter(f => f.isUsed);

    const rows = [["Display Name", "Logical Name", "Type", "Used on Form", "Form Count", "Forms"]];
    subset.forEach(f => rows.push([
      f.displayName,
      f.logicalName,
      f.attrType || "",
      f.isUsed ? "Yes" : "No",
      f.usedOnFormCount,
      f.usedOnForms.map(x => x.label).join(" | ")
    ]));

    const csv  = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href     = url;
    a.download = `${selectedEntity?.LogicalName || "entity"}_fields.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // ── Helpers ──
  function setStatus(msg) { statusText.textContent = msg; }

  function esc(str) {
    if (!str) return "";
    return String(str).replace(/[&<>]/g, m => m === "&" ? "&amp;" : m === "<" ? "&lt;" : "&gt;");
  }

  function loadingHtml(msg) {
    return `<div class="state-screen"><div class="spinner"></div><span style="font-size:11px">${msg}</span></div>`;
  }

  function stateHtml(icon, title, sub) {
    return `<div class="state-screen"><div class="state-icon">${icon}</div><div class="state-title">${title}</div><div class="state-sub">${sub}</div></div>`;
  }
});