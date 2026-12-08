/* ============================================================
   Grand Operation — Ship 2 Grow
   Single-page app. All data goes through GOData (data.js).
   Roles: owner (all stores) · manager (own store) · stock
   (boxes & stock only).
   ============================================================ */
(function () {
  "use strict";
  var D = window.GOData;
  var LS_SESSION = "grandops_session_v1";

  var state = {
    user: null,
    view: "home",
    storeId: null,        // store detail / filtered views
    stockStoreId: null,
    boxStoreId: "ALL",
    dueStoreId: "ALL",
    purchaseSearch: "",
    payMode: "Cash",
    billItems: [{ name: "", qty: "", rate: "", amount: "" }],
    boxItems: [{ name: "", qty: "" }],
    boxForm: null,        // Pack a Box field values kept across item-row re-renders
    boxFormDay: null,
    boxWarn: null,        // {items:[...]} pending box confirmation
    flowOpenId: null,     // flow (waybill) whose detail is open in the Boxes tab
    looseOpen: false,     // loose-boxes detail open in the Boxes tab (v24)
    editBoxId: null,      // box being edited in place via the Pack a Box form (v24)
    addToFlowId: null,    // completed flow the Pack a Box form is adding a box to (v24)
    flowJustMade: null,   // id of the most recently completed flow (highlighted in the list)
    courierPanel: null,   // flow id whose courier add/edit panel is open in the flow detail
    reqPanel: null,       // {type, coll, recordId, label}
    duePanel: null,       // id of the due whose Record Return panel is open
    ordItems: [{ name: "", qty: "" }],  // item lines of the New Order form
    ordSupplier: "",      // supplier typed on the New Order form
    ordDate: null,        // date on the New Order form (defaults to today)
    ordStore: null,       // store picked on the New Order form (owner/stock)
    ordDelConfirm: null,  // order id awaiting a second tap to delete
    ordEditId: null,      // order id currently loaded in the order form for editing
    fundDelConfirm: null, // funds id awaiting a second tap to delete (owner only)
    supEdit: null,        // supplier id whose WhatsApp edit box is open in Settings
    itemEdit: null,       // catalogue item id whose SKU edit box is open in Settings
    itemDelConfirm: null, // catalogue item id awaiting a second tap to delete (owner)
    itemFormOpen: false,  // Settings "Add Item" form visibility
    esStore: null,        // store selected in the Settings Edit Store card
    stockFrom: "",        // stock date filter: from ("" = all time)
    stockTo: null,        // stock date filter: to (null = today)
    stockOpen: null,      // stock item name whose date-wise detail is open
    salePanel: null,      // stock item name whose Record Sale panel is open
    saleWarn: null,       // {storeId, name, qty, date, left} sale pending "Record Anyway"
    saleDelConfirm: null, // sale id awaiting a second tap to delete
    stockLoc: "godown",   // stock page location: "godown" | "amazon"
    amzOpen: null,        // amazon item name whose detail row is open
    amzSalePanel: null,   // amazon item name whose Amazon Sale panel is open
    amzSaleDelConfirm: null, // amzSales id awaiting a second tap to delete
    amzResetConfirm: null, // store id awaiting a second tap on Opening Stock Reset (owner)
    amzDispatch: null,    // flow id whose "Sent to Amazon" panel is open
    flowDelConfirm: null, // flow id awaiting a second tap on Delete Waybill (owner)
    amzImport: null,      // {fileName, rows} parsed report awaiting preview/apply
    itemsFile: null,      // {fileName, data, storeId} parsed Items File awaiting preview/apply
    purchMode: "list",    // purchases view: "list" | "supplier"
    supName: "",          // supplier chosen in the By Supplier view
    imgPick: null,        // {form, index} line whose 📷 button was tapped
    exportOpen: false,    // export/download modal visibility
    exp: null,            // {storeId, format, sel:{key:bool}} while modal is open
    lightbox: null        // receipt photo data URL while the photo viewer is open
  };

  /* ---------------- helpers ---------------- */
  function $(sel) { return document.querySelector(sel); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtR(n) {
    n = Math.round((+n || 0) * 100) / 100;
    return "R " + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  var MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  function fmtDate(iso) {
    if (!iso) return "";
    var d = new Date(String(iso).slice(0, 10) + "T00:00:00");
    if (isNaN(d)) return esc(iso);
    return String(d.getDate()).padStart(2, "0") + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
  }
  function fmtDateTime(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d)) return fmtDate(iso);
    return fmtDate(iso) + ", " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.classList.add("show");
    setTimeout(function () { t.classList.remove("show"); }, 2400);
  }
  function db() { return D.snapshot(); }

  /* ---------------- receipt photo helpers ---------------- */
  var PHOTO_MAX_SIDE = 1200;    // px — longest side after compression
  var PHOTO_TARGET_LEN = 400000; // data-URL chars ≈ 300 KB of JPEG (Firestore docs cap at 1 MB)
  function fitDimensions(w, h, maxSide) {
    w = +w || 0; h = +h || 0;
    if (!w || !h) return { width: 0, height: 0 };
    var scale = Math.min(1, maxSide / Math.max(w, h));
    return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
  }
  // Reads an image File, shrinks it on a canvas and calls cb(err, jpegDataUrl).
  // Quality steps down until the data URL is under PHOTO_TARGET_LEN.
  function compressImageFile(file, cb) {
    var reader = new FileReader();
    reader.onerror = function () { cb(new Error("Could not read that photo.")); };
    reader.onload = function () {
      var img = new Image();
      img.onerror = function () { cb(new Error("That file is not a photo.")); };
      img.onload = function () {
        try {
          var dim = fitDimensions(img.naturalWidth || img.width, img.naturalHeight || img.height, PHOTO_MAX_SIDE);
          var canvas = document.createElement("canvas");
          canvas.width = dim.width; canvas.height = dim.height;
          canvas.getContext("2d").drawImage(img, 0, 0, dim.width, dim.height);
          var qualities = [0.72, 0.55, 0.4];
          var url = "";
          for (var i = 0; i < qualities.length; i++) {
            url = canvas.toDataURL("image/jpeg", qualities[i]);
            if (url.length <= PHOTO_TARGET_LEN) break;
          }
          cb(null, url);
        } catch (e) { cb(e); }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }
  function openLightbox(src) { if (src) { state.lightbox = src; render(); } }
  function closeLightbox() { state.lightbox = null; render(); }
  function lightboxHtml() {
    return '<div class="lightbox" id="lbOverlay">' +
      '<button class="lightbox-x" id="lbClose" aria-label="Close photo">✕</button>' +
      '<img src="' + state.lightbox + '" alt="Receipt photo"></div>';
  }
  function bindLightbox() {
    var ov = $("#lbOverlay");
    if (!ov) return;
    $("#lbClose").addEventListener("click", closeLightbox);
    ov.addEventListener("click", function (e) { if (e.target === ov) closeLightbox(); });
  }
  // Any thumbnail carrying a purchase id opens that purchase's receipt photo.
  function bindPhotoThumbs() {
    document.querySelectorAll("[data-photo-pid]").forEach(function (im) {
      im.addEventListener("click", function () {
        var p = db().purchases.filter(function (x) { return x.id === im.getAttribute("data-photo-pid"); })[0];
        if (p) openLightbox(p.receiptPhoto);
      });
    });
  }
  function storeById(id) { return db().stores.filter(function (s) { return s.id === id; })[0]; }
  function storeName(id) { var s = storeById(id); return s ? s.name : "—"; }
  function initials(name) {
    return name.split(/[\s/]+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join("").toUpperCase();
  }
  function isOwner() { return state.user && state.user.role === "owner"; }
  function isStock() { return state.user && state.user.role === "stock"; }
  function myStoreId() { return state.user ? state.user.storeId : null; }
  function pendingCount() {
    var d = db();
    var reqs = d.requests.filter(function (r) { return r.status === "Pending"; }).length;
    var trs = d.transfers.filter(function (t) { return t.status === "Pending"; }).length;
    return reqs + trs;
  }
  function canSeeStore(storeId) {
    if (isOwner() || isStock()) return true;
    return myStoreId() === storeId;
  }

  /* ---------------- store picker (button group) ----------------
     Replaces native <select> dropdowns for choosing a store:
     each store is a tappable button; the selected one is filled
     with the purple gradient. Values live in pickerVals keyed by
     picker id and are (re)initialised every time a view renders
     its picker, so existing handlers just call pickVal(id). */
  var pickerVals = {};
  function storePickHtml(id, stores, selectedId, opts) {
    opts = opts || {};
    if (selectedId == null) selectedId = stores.length ? stores[0].id : selectedId;
    pickerVals[id] = selectedId;
    var btns = "";
    if (opts.includeAll) {
      btns += '<button type="button" class="spick-btn' + (selectedId === "ALL" ? " on" : "") +
        '" data-pick="' + id + '" data-val="ALL">' + esc(opts.allLabel || "All Stores") + "</button>";
    }
    btns += stores.map(function (s) {
      return '<button type="button" class="spick-btn' + (s.id === selectedId ? " on" : "") +
        '" data-pick="' + id + '" data-val="' + s.id + '" title="' + esc(s.name) + '">' + esc(s.name) + "</button>";
    }).join("");
    return '<div class="store-pick" id="pk-' + id + '">' + btns + "</div>";
  }
  function pickVal(id) { return pickerVals[id]; }
  function bindStorePicker(id, onChange) {
    var box = document.getElementById("pk-" + id);
    if (!box) return;
    box.querySelectorAll("[data-pick]").forEach(function (b) {
      b.addEventListener("click", function () {
        var v = b.getAttribute("data-val");
        pickerVals[id] = v;
        box.querySelectorAll("[data-pick]").forEach(function (x) {
          x.classList.toggle("on", x === b);
        });
        if (onChange) onChange(v);
      });
    });
  }

  /* ---------------- item & supplier catalogues ----------------
     Suppliers remain the existing suppliers collection (names
     typed on bills still join it on save). ITEMS are different
     since v20 (owner's order): the catalogue is EXPLICIT only —
     Items File loads plus items the owner adds in Settings.
     Names typed on bills/boxes/orders do NOT join it, and
     suggestions come from the catalogue alone, so an item the
     owner deletes stays deleted even though old bills and boxes
     still carry its name as history text. */
  function cleanName(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  }
  function catalogueRecordName(rec) {
    return cleanName(typeof rec === "string" ? rec : rec && rec.name);
  }
  function uniqueNames(names) {
    var seen = {}, out = [];
    (names || []).forEach(function (raw) {
      var name = cleanName(raw), key = name.toLowerCase();
      if (!name || seen[key]) return;
      seen[key] = true; out.push(name);
    });
    return out;
  }
  function supplierNames() {
    var d = db(), names = [];
    (d.suppliers || []).forEach(function (s) { names.push(catalogueRecordName(s)); });
    (d.purchases || []).forEach(function (p) { names.push(p.supplier); });
    return uniqueNames(names);
  }
  /* All suggestable item names — the explicit catalogue ONLY
     (v20). When a store is known (the form's store), catalogue
     items TAGGED for that store come first, then untagged items
     (they belong to every store), then items tagged for other
     stores — nothing is hidden, only re-ordered, so the store's
     own items are one tap away. */
  function itemNames(storeId) {
    var d = db(), names = [];
    (d.items || []).forEach(function (it) { names.push(catalogueRecordName(it)); });
    var all = uniqueNames(names);
    if (!storeId) return all;
    var mine = {}, other = {};
    (d.items || []).forEach(function (it) {
      var key = catalogueRecordName(it).toLowerCase();
      if (!key || !it.storeId) return;
      if (it.storeId === storeId) mine[key] = true; else other[key] = true;
    });
    if (!Object.keys(mine).length && !Object.keys(other).length) return all;
    var first = [], mid = [], last = [];
    all.forEach(function (n) {
      var k = n.toLowerCase();
      if (mine[k]) first.push(n);
      else if (other[k]) last.push(n);
      else mid.push(n);
    });
    return first.concat(mid, last);
  }
  function matchingNames(names, query, limit) {
    var q = cleanName(query).toLowerCase(), lim = limit || 8;
    if (!q) return names.slice(0, lim);
    var starts = [], contains = [];
    names.forEach(function (name) {
      var low = name.toLowerCase();
      if (low.indexOf(q) === 0) starts.push(name);
      else if (low.indexOf(q) >= 0) contains.push(name);
    });
    return starts.concat(contains).slice(0, lim);
  }
  function suggestListHtml(id) {
    return '<div class="suggest-list" id="' + id + '" role="listbox" hidden></div>';
  }
  function bindAutocomplete(input, list, namesFn, onPick) {
    if (!input || !list) return;
    var picked = false;
    function close() { list.hidden = true; list.innerHTML = ""; }
    function open() {
      var matches = matchingNames(namesFn(), input.value);
      if (!matches.length) { close(); return; }
      list.innerHTML = matches.map(function (name) {
        return '<button type="button" class="suggest-item" role="option" data-suggest="' + esc(name) + '">' + esc(name) + "</button>";
      }).join("");
      list.hidden = false;
      list.querySelectorAll("[data-suggest]").forEach(function (btn) {
        function choose(e) {
          if (e) e.preventDefault();
          if (picked && input.value === btn.getAttribute("data-suggest")) return;
          picked = true;
          input.value = btn.getAttribute("data-suggest");
          close();
          if (onPick) onPick(input.value);
          setTimeout(function () { picked = false; }, 0);
        }
        btn.addEventListener("mousedown", choose);
        btn.addEventListener("click", choose);
      });
    }
    input.addEventListener("input", open);
    input.addEventListener("focus", open);
    input.addEventListener("blur", function () { setTimeout(close, 140); });
    input.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  }
  function ensureSupplierCatalogue(name) {
    var clean = cleanName(name);
    if (!clean) return Promise.resolve(null);
    var exists = (db().suppliers || []).some(function (s) {
      return catalogueRecordName(s).toLowerCase() === clean.toLowerCase();
    });
    if (exists) return Promise.resolve(null);
    return D.add("suppliers", { name: clean, addedBy: state.user ? state.user.email : "", whatsapp: "" });
  }
  /* ---------------- supplier WhatsApp + item images ----------------
     Suppliers carry a WhatsApp number used to send orders.
     Numbers are stored in international format: a South African
     local number (082...) is normalised to 2782...; anything
     already starting with the country code is kept as digits. */
  function normWhatsApp(raw) {
    var d = String(raw == null ? "" : raw).replace(/\D/g, "");
    if (!d) return "";
    if (d.charAt(0) === "0") d = "27" + d.slice(1);
    else if (d.indexOf("27") !== 0 && d.length === 9) d = "27" + d;
    return d;
  }
  function supplierRecord(name) {
    var key = cleanName(name).toLowerCase();
    if (!key) return null;
    return (db().suppliers || []).filter(function (s) {
      return catalogueRecordName(s).toLowerCase() === key;
    })[0] || null;
  }
  function supplierWhatsApp(name) {
    var rec = supplierRecord(name);
    return rec ? normWhatsApp(rec.whatsapp) : "";
  }
  // Sets (or creates) a supplier's WhatsApp number.
  function upsertSupplierWhatsApp(name, rawNum) {
    var clean = cleanName(name), num = normWhatsApp(rawNum);
    if (!clean || !num) return Promise.resolve(false);
    var rec = supplierRecord(clean);
    if (rec) return D.update("suppliers", rec.id, { whatsapp: num }).then(function () { return true; });
    return D.add("suppliers", { name: clean, whatsapp: num, addedBy: state.user ? state.user.email : "" })
      .then(function () { return true; });
  }
  function itemRecord(name) {
    var key = cleanName(name).toLowerCase();
    if (!key) return null;
    return (db().items || []).filter(function (it) {
      return catalogueRecordName(it).toLowerCase() === key;
    })[0] || null;
  }
  // Catalogue lookup by Amazon SKU (one SKU per item name). The
  // SKU is how Seller Central report rows find their item.
  function itemSku(name) {
    var rec = itemRecord(name);
    return rec && rec.sku ? String(rec.sku) : "";
  }
  function itemBySku(sku) {
    var key = String(sku == null ? "" : sku).trim().toLowerCase();
    if (!key) return null;
    return (db().items || []).filter(function (it) {
      return it && it.sku && String(it.sku).trim().toLowerCase() === key;
    })[0] || null;
  }
  function itemImage(name) {
    var rec = itemRecord(name);
    return rec && rec.image ? rec.image : "";
  }
  // Small rounded catalogue thumbnail; tapping opens the lightbox
  // (handled by the delegated click listener in boot()).
  function itemThumbHtml(name) {
    var img = itemImage(name);
    if (!img) return "";
    return '<img class="item-thumb" data-itemthumb="' + esc(cleanName(name)) + '" src="' + img + '" alt="Photo of ' + esc(cleanName(name)) + '">';
  }
  /* The media cell of an item line (bill / box / order forms):
     the item's catalogue thumbnail when it has one, plus a 📷
     button to attach or change the photo. */
  function lineMediaHtml(form, i, name) {
    return '<div class="line-media" data-media="' + form + ":" + i + '">' +
      itemThumbHtml(name) +
      '<button type="button" class="img-btn" data-imgpick="' + form + ":" + i + '" title="Add / change item photo">📷</button></div>';
  }
  function lineNameOf(form, i) {
    if (form === "bill") return state.billItems[i] ? state.billItems[i].name : "";
    if (form === "box") return state.boxItems[i] ? state.boxItems[i].name : "";
    if (form === "order") return state.ordItems[i] ? state.ordItems[i].name : "";
    return "";
  }
  // Rebuilds one line's media cell after its item name changed, so
  // the catalogue photo appears as soon as a known item is picked.
  function refreshLineMedia(form, i) {
    var cell = document.querySelector('[data-media="' + form + ":" + i + '"]');
    if (!cell) return;
    var tmp = document.createElement("div");
    tmp.innerHTML = lineMediaHtml(form, i, lineNameOf(form, i));
    cell.replaceWith(tmp.firstChild);
  }
  /* Saves a photo for a catalogue item. Attaching the FIRST photo
     is saved straight away by any role; CHANGING an existing photo
     is direct for the owner and goes through an approval request
     ("Item Image Change") for everyone else. */
  function applyItemImage(name, url) {
    var clean = cleanName(name);
    if (!clean) { toast("Type the item name first"); return Promise.resolve(); }
    var rec = itemRecord(clean);
    if (!rec) {
      return D.add("items", { name: clean, image: url, addedBy: state.user ? state.user.email : "" })
        .then(function () { toast("Item photo saved ✔"); });
    }
    if (!rec.image) {
      return D.update("items", rec.id, { image: url })
        .then(function () { toast("Item photo saved ✔"); });
    }
    if (isOwner()) {
      return D.update("items", rec.id, { image: url })
        .then(function () { toast("Item photo updated ✔"); });
    }
    return D.add("requests", {
      type: "Item Image Change", target: "Item", targetId: rec.id,
      storeId: myStoreId() || "",
      requestedBy: state.user ? state.user.email : "",
      details: "Change photo of item “" + clean + "”",
      payload: { coll: "items", recordId: rec.id, patch: { image: url } },
      status: "Pending", decidedBy: ""
    }).then(function () { toast("Photo change sent to owner for approval ✔"); });
  }
  // Shared change-handler for the hidden file inputs behind the
  // 📷 line buttons: compresses the picked photo, then saves it
  // for the item named on the line that was tapped.
  function handleItemImageFile(form, file) {
    if (!file || !state.imgPick || state.imgPick.form !== form) return;
    var index = state.imgPick.index;
    if (form === "bill") readBillForm();
    if (form === "box") readBoxForm();
    if (form === "order") readOrderForm();
    var name = lineNameOf(form, index);
    if (!cleanName(name)) { toast("Type the item name first"); return; }
    toast("Processing photo…");
    compressImageFile(file, function (err, url) {
      if (err) { toast(err.message || "Photo could not be added."); return; }
      applyItemImage(name, url).then(function () { render(); });
    });
  }
  /* Adds names to the catalogue when a caller EXPLICITLY asks.
     Since v20 the bill/box/order save flows no longer call this —
     typed names must not auto-join the catalogue (owner's order:
     the catalogue is Items Files + Settings only). Kept for the
     import/test surface that still drives it deliberately. */
  function ensureItemCatalogue(names) {
    var wanted = uniqueNames(names);
    return wanted.reduce(function (chain, name) {
      return chain.then(function () {
        var exists = (db().items || []).some(function (it) {
          return catalogueRecordName(it).toLowerCase() === name.toLowerCase();
        });
        if (exists) return null;
        return D.add("items", { name: name, addedBy: state.user ? state.user.email : "", image: "" });
      });
    }, Promise.resolve());
  }
  function purchaseItemRate(it) {
    var rate = parseFloat(it && it.rate);
    if (isFinite(rate)) return rate;
    var qty = parseFloat(it && it.qty) || 0;
    return qty ? (parseFloat(it && it.amount) || 0) / qty : 0;
  }
  function billLineAmount(it) {
    var qty = parseFloat(it && it.qty) || 0;
    var rate = parseFloat(it && it.rate);
    if (!isFinite(rate)) rate = purchaseItemRate(it);
    return Math.round(qty * rate * 100) / 100;
  }
  function formatQty(qty) {
    var n = parseFloat(qty) || 0;
    return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000);
  }
  function boxItemsText(box) {
    if (!box) return "";
    if (box.itemsText) return String(box.itemsText);
    if (Array.isArray(box.items)) {
      return D.parseBoxItems(box.items).map(function (it) {
        return it.name + " x " + formatQty(it.qty);
      }).join("\n");
    }
    return String(box.items || "");
  }

  /* ---------------- auth ---------------- */
  function login(email, pin) {
    email = String(email || "").trim().toLowerCase();
    var u = db().users.filter(function (x) {
      return x.email.toLowerCase() === email && String(x.pin) === String(pin).trim();
    })[0];
    return u || null;
  }
  function restoreSession() {
    try {
      var email = localStorage.getItem(LS_SESSION);
      if (!email) return;
      var u = db().users.filter(function (x) { return x.email.toLowerCase() === email.toLowerCase(); })[0];
      if (u) { state.user = u; state.view = defaultView(u); }
    } catch (e) {}
  }
  function defaultView(u) {
    if (u.role === "owner") return "home";
    if (u.role === "stock") return "boxes";
    return "add";
  }
  function signOut() {
    try { localStorage.removeItem(LS_SESSION); } catch (e) {}
    state.user = null; state.lightbox = null; render();
  }

  /* ---------------- shell ---------------- */
  var NAV = {
    owner: [
      ["home", "🏠", "Home"], ["funds", "💰", "Funds"], ["approvals", "✅", "Approvals"],
      ["dues", "🤝", "Dues"], ["purchases", "🧾", "Purchases"], ["stock", "📦", "Stock"],
      ["boxes", "🧰", "Boxes"], ["orders", "🛒", "Orders"], ["settings", "⚙️", "Stores"]
    ],
    manager: [
      ["home", "🏠", "Home"], ["add", "🧾", "Add Bill"], ["purchases", "🛒", "Purchases"], ["transfer", "🔁", "Transfer"],
      ["dues", "🤝", "Dues"], ["boxes", "🧰", "Boxes"], ["stock", "📦", "Stock"],
      ["orders", "🛒", "Orders"], ["requests", "📨", "Requests"]
    ],
    stock: [
      // v20 (owner): Bula's world is boxes only — no Stock tab,
      // no Orders tab, no money anywhere. Home is a simple
      // boxes/waybills summary (no Reminders card either).
      ["home", "🏠", "Home"], ["boxes", "🧰", "Boxes"], ["requests", "📨", "Requests"]
    ]
  };

  function render() {
    var app = $("#app");
    if (!state.user) { app.innerHTML = loginView(); bindLogin(); return; }
    var nav = NAV[state.user.role] || NAV.manager;
    app.innerHTML =
      '<header class="app-header">' +
        '<div class="brand"><img class="brand-logo" src="icon-192.png" alt="">Grand Operation</div>' +
        '<div class="header-row">' +
          '<span class="chip"><span class="dot"></span>ONLINE</span>' +
          (D.mode === "local" ? '<span class="chip demo">DEMO · local data</span>' : "") +
          '<span class="chip role">' + esc(roleLabel(state.user.role)) + "</span>" +
          '<span class="chip">' + esc(state.user.email) + "</span>" +
          '<span class="header-actions">' +
            '<button class="hbtn" id="btnExport">⬇ Download</button>' +
            '<button class="hbtn" id="btnOut">Sign out</button>' +
          "</span>" +
        "</div>" +
      "</header>" +
      "<main>" + viewHtml() + "</main>" +
      '<nav class="bottom-nav">' + nav.map(function (n) {
        var badge = (n[0] === "approvals" && pendingCount() > 0)
          ? '<span class="nav-badge">' + pendingCount() + "</span>" : "";
        return '<button data-nav="' + n[0] + '" class="' + (state.view === n[0] ? "active" : "") + '">' +
          '<span class="ic">' + n[1] + "</span>" + n[2] + badge + "</button>";
      }).join("") + "</nav>" +
      (state.exportOpen && state.exp ? exportModalHtml() : "") +
      (state.lightbox ? lightboxHtml() : "");
    bindShell(); bindView();
    if (state.exportOpen) bindExportModal();
    if (state.lightbox) bindLightbox();
  }
  function roleLabel(r) { return r === "owner" ? "OWNER" : r === "stock" ? "STOCK MANAGER" : "MANAGER"; }

  function bindShell() {
    document.querySelectorAll("[data-nav]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.view = b.getAttribute("data-nav"); state.reqPanel = null; state.duePanel = null; state.flowOpenId = null; state.looseOpen = false; state.editBoxId = null; state.addToFlowId = null; state.courierPanel = null; state.amzDispatch = null; state.flowDelConfirm = null; render();
        window.scrollTo(0, 0);
      });
    });
    var out = $("#btnOut"); if (out) out.addEventListener("click", signOut);
    var ex = $("#btnExport"); if (ex) ex.addEventListener("click", openExportModal);
  }

  function viewHtml() {
    switch (state.view) {
      case "home": return homeView();
      case "store": return storeDetailView();
      case "funds": return fundsView();
      case "add": return purchaseFormView();
      case "purchases": return purchasesView();
      case "transfer": return transferView();
      case "approvals": return approvalsView();
      case "requests": return myRequestsView();
      case "dues": return duesView();
      case "boxes": return boxesView();
      case "stock": return stockView();
      case "amzimport": return amzImportView();
      case "itemsfile": return itemsFileView();
      case "orders": return ordersView();
      case "settings": return settingsView();
      default: return homeView();
    }
  }
  function bindView() {
    var fn = {
      home: bindHome, store: bindStoreDetail, funds: bindFunds, add: bindPurchaseForm,
      purchases: bindPurchases, transfer: bindTransfer, approvals: bindApprovals,
      requests: bindRequests, dues: bindDues, boxes: bindBoxes, stock: bindStock,
      orders: bindOrders, settings: bindSettings, amzimport: bindAmzImport,
      itemsfile: bindItemsFile
    }[state.view];
    if (fn) fn();
  }

  /* ---------------- login view ---------------- */
  function loginView() {
    return '<div class="login-wrap"><div class="login-card">' +
      '<div class="logo"><img class="login-logo" src="icon-192.png" alt="Grand Operation">Grand Operation</div>' +
      '<p class="hint">Sign in once with internet. After that this app remembers you on this device and works offline too.</p>' +
      '<label class="flabel">Your Gmail</label>' +
      '<input class="finput" id="liEmail" type="email" autocomplete="username" placeholder="you@gmail.com">' +
      '<label class="flabel">Your PIN (given by owner)</label>' +
      '<input class="finput" id="liPin" type="password" inputmode="numeric" autocomplete="current-password" placeholder="4-digit PIN" maxlength="6">' +
      '<div id="liErr"></div>' +
      '<label class="checkline"><input type="checkbox" id="liRemember" checked> Remember me on this device</label>' +
      '<button class="btn" id="liBtn">Connect →</button>' +
      (D.mode === "local" ? '<p class="hint">Demo mode: use officecentral786@gmail.com · PIN 5015 (owner)</p>' : "") +
      "</div></div>";
  }
  function bindLogin() {
    $("#liBtn").addEventListener("click", function () {
      var u = login($("#liEmail").value, $("#liPin").value);
      if (!u) { $("#liErr").innerHTML = '<div class="err">Wrong email or PIN. Please try again.</div>'; return; }
      state.user = u; state.view = defaultView(u);
      if ($("#liRemember").checked) {
        try { localStorage.setItem(LS_SESSION, u.email); } catch (e) {}
      }
      toast("Welcome! Signed in as " + roleLabel(u.role));
      render();
    });
  }

  /* ---------------- home reminders ----------------
     Owner's rule (2026-12-08): reminders go to the OWNER and the
     MANAGERS (each manager only his own store) — NEVER to the
     stock role. Bula's Home is the simple summary in
     stockHomeHtml() and never calls this; no reminder content is
     rendered for him anywhere (the Pack a Box low-stock guard
     also skips the stock role — see saveBoxFromForm). */
  function daysOld(dateStr) {
    if (!dateStr) return 0;
    var then = new Date(String(dateStr).slice(0, 10) + "T00:00:00");
    var now = new Date(todayStr() + "T00:00:00");
    if (isNaN(then) || isNaN(now)) return 0;
    return Math.round((now - then) / 86400000);
  }
  function remindersHtml() {
    var d = db(), rows = [];
    if (isOwner()) {
      var pc = pendingCount();
      if (pc > 0) rows.push({ icon: "✅", view: "approvals", text: "<b>" + pc + "</b> approval" + (pc === 1 ? "" : "s") + " waiting for you" });
    } else {
      var minePending = (d.requests || []).filter(function (r) {
        return r.requestedBy === state.user.email && r.status === "Pending";
      }).length + (d.transfers || []).filter(function (t) {
        return t.requestedBy === state.user.email && t.status === "Pending";
      }).length;
      if (minePending > 0) rows.push({ icon: "📨", view: "requests", text: "<b>" + minePending + "</b> of your requests still pending" });
    }
    if (canFlow()) {
      var dr = draftFlow();
      if (dr) {
        var nBoxes = flowBoxes(dr.id).length;
        rows.push({ icon: "📝", view: "boxes", text: "<b>1 draft flow</b> — " + nBoxes + (nBoxes === 1 ? " box" : " boxes") + ", not completed" });
      }
    }
    var lowCount = 0, negCount = 0;
    d.stores.filter(function (s) { return canSeeStore(s.id); }).forEach(function (s) {
      D.computeStock(d, s.id).forEach(function (r) {
        if (r.left < 0) { negCount++; lowCount++; }
        else if (r.left <= 3) lowCount++;
      });
    });
    if (lowCount > 0) {
      rows.push({ icon: "⚠️", view: "stock",
        text: (negCount > 0 ? "<b>" + negCount + "</b> item" + (negCount === 1 ? "" : "s") + " with NEGATIVE stock · " : "") +
          "<b>" + lowCount + "</b> item" + (lowCount === 1 ? "" : "s") + " low on stock (Left ≤ 3)" });
    }
    var duesRem = 0;
    (d.dues || []).forEach(function (du) {
      if (du.status === "Settled") return;
      var visible = isOwner() || isStock() || du.debtorStoreId === myStoreId() || du.creditorStoreId === myStoreId();
      if (visible) duesRem += dueRemaining(du);
    });
    if (duesRem > 0) rows.push({ icon: "🤝", view: "dues", text: "Open dues: <b>" + fmtR(duesRem) + "</b> still outstanding" });
    // Order-received reminder (v20, owner's rule + wording): an
    // order still Pending on its THIRD day (order day = day 1,
    // so age ≥ 2 days) nags the owner, the order's store manager
    // and its creator to mark it received — one row per order.
    var dueOrders = (d.orders || []).filter(function (o) {
      return o.status === "Pending" && daysOld(o.date) >= 2 &&
        (isOwner() || o.storeId === myStoreId() || o.createdBy === state.user.email);
    }).sort(function (a, b) { return String(a.date || "").localeCompare(String(b.date || "")); });
    dueOrders.slice(0, 4).forEach(function (o) {
      rows.push({ icon: "🛒", view: "orders",
        text: "Order #" + esc(o.orderNo) + " (" + esc(o.supplier || "") + ") — aap ne order kiya tha, mil gaya hai to <b>Mark Received</b> kar dein." });
    });
    if (dueOrders.length > 4) {
      rows.push({ icon: "🛒", view: "orders",
        text: "<b>" + (dueOrders.length - 4) + "</b> aur orders bhi received mark karne baqi hain" });
    }
    // Amazon stage: items running out AT AMAZON need a fresh
    // order long before the godown notices. Out of stock (and
    // nothing inbound) is flagged first, then the lowest Left.
    var amzCands = [];
    d.stores.filter(function (s) { return canSeeStore(s.id); }).forEach(function (s) {
      amzStockDetail(s.id).forEach(function (r) {
        if (r.received <= 0 || r.left > 2) return;
        amzCands.push({ store: s, r: r, out: r.left <= 0 });
      });
    });
    amzCands.sort(function (a, b) {
      if (a.out !== b.out) return a.out ? -1 : 1;
      return a.r.left - b.r.left;
    });
    amzCands.slice(0, 4).forEach(function (c) {
      rows.push({ icon: "🛒", view: "stock", amzStore: c.store.id,
        text: c.out
          ? "<b>" + esc(c.r.name) + "</b> Amazon par <b>KHATAM</b> — 0 bacha (" + esc(c.store.name) + ") — new order karein"
          : "<b>" + esc(c.r.name) + "</b> Amazon me sirf <b>" + formatQty(c.r.left) + "</b> bacha (" + esc(c.store.name) + ") — new order karein" });
    });
    if (amzCands.length > 4) {
      rows.push({ icon: "🛒", view: "stock", amzStore: amzCands[4].store.id,
        text: "<b>" + (amzCands.length - 4) + "</b> aur items Amazon me kam hain — Amazon stock dekhein" });
    }

    var html = '<div class="card remind-card"><h3>🔔 Reminders / Tawajjo</h3>';
    if (!rows.length) {
      html += '<div class="remind-ok">✅ Sab theek hai — nothing needs attention.</div>';
    } else {
      html += rows.map(function (r) {
        return '<button type="button" class="remind-row" data-goto="' + r.view + '"' +
          (r.amzStore ? ' data-amzstore="' + r.amzStore + '"' : "") + ">" +
          '<span class="ric">' + r.icon + '</span><span>' + r.text + '</span><span class="rgo">→</span></button>';
      }).join("");
    }
    return html + "</div>";
  }

  /* Stock person's Home (v20): a simple boxes/waybills summary —
     no Reminders card, no money, nothing else. His world is the
     Boxes tab; this just shows where things stand. */
  function stockHomeHtml() {
    var d = db();
    var boxes = d.boxes || [];
    var done = flowsArr().filter(function (f) { return f.status === "done" && flowIsLive(f); }).length;
    var dr = draftFlow();
    return '<div class="card"><h3>🧰 Boxes &amp; Waybills</h3>' +
      '<div class="kv"><span class="mut">Boxes packed</span><b>' + boxes.length + "</b></div>" +
      '<div class="kv"><span class="mut">Waybills (flows) made</span><b>' + done + "</b></div>" +
      (dr ? '<div class="kv"><span class="mut">Waybill in progress</span><b>' +
        flowBoxes(dr.id).length + (flowBoxes(dr.id).length === 1 ? " box" : " boxes") + "</b></div>" : "") +
      '<div class="btn-row"><button class="btn" data-goto="boxes" type="button">🧰 Go to Boxes</button></div></div>';
  }

  /* ---------------- owner home / ledger ---------------- */
  function homeView() {
    var d = db();
    if (!isOwner()) {
      if (isStock()) return '<div class="view">' + stockHomeHtml() + "</div>";
      var html = '<div class="view">' + remindersHtml();
      {
        var st = D.computeStoreStats(d, myStoreId());
        if (st) {
          html += '<div class="section-title">My Store</div>' +
            '<button class="store-row" data-store="' + st.store.id + '">' +
            '<span class="avatar">' + esc(initials(st.store.name)) + "</span>" +
            '<span><span class="sname">' + esc(st.store.name) + '</span>' +
            '<span class="ssub" style="display:block">Opening ' + fmtR(st.opening) + " · Purchases " + fmtR(st.purchases) + "</span></span>" +
            '<span class="sbal"><span class="amt">' + fmtR(st.balance) + "</span>" +
            '<span style="display:block">' +
              (st.owes ? '<span class="owes">Owes ' + fmtR(st.owes) + "</span> " : "") +
              (st.gets ? '<span class="gets">Gets ' + fmtR(st.gets) + "</span>" : "") +
            "</span></span></button>";
        }
      }
      return html + "</div>";
    }
    var stats = d.stores.map(function (s) { return D.computeStoreStats(d, s.id); });
    var total = stats.reduce(function (a, s) { return a + s.balance; }, 0);
    var html2 = '<div class="view"><div class="tiles">' +
      '<div class="tile"><div class="num">' + d.stores.length + '</div><div class="lbl">Stores</div></div>' +
      '<div class="tile"><div class="num">' + pendingCount() + '</div><div class="lbl">Pending</div></div>' +
      '<div class="tile total"><div class="num">' + fmtR(total) + '</div><div class="lbl">Total Balance</div></div></div>';
    html2 += remindersHtml();
    html2 += '<div class="section-title">All Stores</div>';
    html2 += stats.map(function (st) {
      return '<button class="store-row" data-store="' + st.store.id + '">' +
        '<span class="avatar">' + esc(initials(st.store.name)) + "</span>" +
        '<span><span class="sname">' + esc(st.store.name) + '</span>' +
        '<span class="ssub" style="display:block">Opening ' + fmtR(st.opening) + " · Purchases " + fmtR(st.purchases) + "</span></span>" +
        '<span class="sbal"><span class="amt">' + fmtR(st.balance) + "</span>" +
        '<span style="display:block">' +
          (st.owes ? '<span class="owes">Owes ' + fmtR(st.owes) + "</span> " : "") +
          (st.gets ? '<span class="gets">Gets ' + fmtR(st.gets) + "</span>" : "") +
        "</span></span></button>";
    }).join("");
    return html2 + "</div>";
  }
  function bindHome() {
    document.querySelectorAll("[data-store]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.storeId = b.getAttribute("data-store"); state.view = "store"; render(); window.scrollTo(0, 0);
      });
    });
    document.querySelectorAll("[data-goto]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.view = b.getAttribute("data-goto"); state.reqPanel = null; state.duePanel = null;
        state.flowOpenId = null; state.looseOpen = false; state.editBoxId = null; state.addToFlowId = null; state.courierPanel = null;
        var amzStore = b.getAttribute("data-amzstore");
        if (amzStore) { state.stockStoreId = amzStore; state.stockLoc = "amazon"; }
        else if (state.view === "stock") state.stockLoc = "godown";
        render(); window.scrollTo(0, 0);
      });
    });
  }

  /* ---------------- store detail ---------------- */
  function storeDetailView() {
    var d = db(), sid = state.storeId;
    var st = D.computeStoreStats(d, sid);
    if (!st || !canSeeStore(sid)) return '<div class="view"><div class="empty">Store not available.</div></div>';
    var rows = [];
    d.funds.forEach(function (f) {
      if (f.storeId === sid) rows.push({ date: f.date, ts: f.createdAt, kind: "Funds Added", amt: +f.amount, sub: "By " + f.byEmail, fid: f.id });
    });
    d.purchases.forEach(function (p) {
      if (p.storeId === sid) rows.push({ date: p.date, ts: p.createdAt, kind: "Purchase · " + p.billNo, amt: -(+p.total), sub: itemsSummary(p) + " · Supplier " + p.supplier + " · by " + p.buyerEmail, pid: p.id, photo: p.receiptPhoto, purchase: p });
      if (p.forStoreId === sid && p.storeId !== sid) rows.push({ date: p.date, ts: p.createdAt, kind: "Stock Received · " + p.billNo, amt: 0, sub: itemsSummary(p) + " · bought by " + storeName(p.storeId), pid: p.id, photo: p.receiptPhoto, purchase: p });
    });
    d.transfers.forEach(function (t) {
      if (t.status !== "Approved") return;
      if (t.toStoreId === sid) rows.push({ date: t.date, ts: t.createdAt, kind: "Transfer In", amt: +t.amount, sub: "From " + storeName(t.fromStoreId) });
      if (t.fromStoreId === sid) rows.push({ date: t.date, ts: t.createdAt, kind: "Transfer Out", amt: -(+t.amount), sub: "To " + storeName(t.toStoreId) });
    });
    d.dues.forEach(function (du) {
      if (du.debtorStoreId === sid) rows.push({ date: du.date, ts: du.createdAt, kind: "Due · owes " + storeName(du.creditorStoreId), amt: 0, sub: "Liye " + fmtR(du.amount) + " · Baqi " + fmtR(dueRemaining(du)) + " · " + dueStatusLabel(du) });
      if (du.creditorStoreId === sid) rows.push({ date: du.date, ts: du.createdAt, kind: "Due · gets from " + storeName(du.debtorStoreId), amt: 0, sub: "Liye " + fmtR(du.amount) + " · Baqi " + fmtR(dueRemaining(du)) + " · " + dueStatusLabel(du) });
    });
    rows.sort(function (a, b) { return String(b.ts || b.date).localeCompare(String(a.ts || a.date)); });

    var html = '<div class="view">' +
      (isOwner() ? '<button class="btn secondary small mb" id="btnBack">← All Stores</button>' : "") +
      '<div class="card"><h3>' + esc(st.store.name) + '</h3>' +
      '<div class="kv"><span class="mut">Manager</span><b>' + esc(st.store.managerEmail) + '</b></div>' +
      '<div class="kv"><span class="mut">WhatsApp</span><b>' + esc(st.store.whatsapp || "—") + '</b></div>' +
      '<div class="kv"><span class="mut">Opening Balance</span><b>' + fmtR(st.opening) + '</b></div>' +
      '<div class="kv"><span class="mut">Funds Added</span><b class="pos">+ ' + fmtR(st.fundsAdded) + '</b></div>' +
      '<div class="kv"><span class="mut">Transfers In / Out</span><b>' + fmtR(st.transfersIn) + " / " + fmtR(st.transfersOut) + '</b></div>' +
      '<div class="kv"><span class="mut">Purchases</span><b class="neg">− ' + fmtR(st.purchases) + '</b></div>' +
      (canSeeCourier() ? '<div class="kv"><span class="mut">Courier Paid (Waybills)</span><b>' + fmtR(storeCourierTotal(st.store.id)) + '</b></div>' : "") +
      '<div class="kv"><span class="mut">Balance</span><b style="font-size:17px">' + fmtR(st.balance) + '</b></div>' +
      '<div class="kv"><span class="owes">Owes ' + fmtR(st.owes) + '</span><span class="gets">Gets ' + fmtR(st.gets) + '</span></div>' +
      "</div>" +
      '<div class="section-title">Full History</div>';
    if (!rows.length) html += '<div class="empty"><span class="big">🗒️</span>No transactions yet.</div>';
    html += rows.map(function (r) {
      if (r.purchase) return purchaseHistoryCard(r);
      return '<div class="list-row"><div class="lr-top"><span class="lr-title">' + esc(r.kind) + "</span>" +
        (r.amt ? '<span class="lr-amt ' + (r.amt > 0 ? "pos" : "neg") + '">' + (r.amt > 0 ? "+" : "−") + " " + fmtR(Math.abs(r.amt)) + "</span>" : "") +
        '</div><div class="lr-sub">' + esc(r.sub) + " · " + fmtDate(r.date) + "</div>" +
        (r.photo ? '<img class="receipt-thumb" data-photo-pid="' + r.pid + '" src="' + r.photo + '" alt="Receipt photo — tap to view">' : "") +
        (r.fid ? fundDelBtnHtml(r.fid) : "") +
        "</div>";
    }).join("");
    return html + "</div>";
  }
  function itemsSummary(p) {
    return (p.items || []).map(function (i) { return i.name + " × " + i.qty; }).join(", ");
  }
  function bindStoreDetail() {
    bindPhotoThumbs();
    bindFundDelete();
    var b = $("#btnBack");
    if (b) b.addEventListener("click", function () { state.view = "home"; render(); });
  }

  /* ---------------- funds ---------------- */
  /* Owner-only two-tap delete for a funds record (same pattern
     as orders/sales): first tap arms the button, second tap
     removes the record and balances recompute. Non-owners never
     see the control — their delete route for other records is
     the Delete Record request, unchanged. */
  function fundDelBtnHtml(fid) {
    if (!isOwner()) return "";
    return state.fundDelConfirm === fid
      ? '<div class="btn-row"><button class="btn red small" data-funddel2="' + fid + '" type="button">⚠ Tap again to delete</button></div>'
      : '<div class="btn-row"><button class="btn secondary small" data-funddel="' + fid + '" type="button">Delete</button></div>';
  }
  function bindFundDelete() {
    document.querySelectorAll("[data-funddel]").forEach(function (b) {
      b.addEventListener("click", function () { state.fundDelConfirm = b.getAttribute("data-funddel"); render(); });
    });
    document.querySelectorAll("[data-funddel2]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-funddel2");
        state.fundDelConfirm = null;
        D.remove("funds", id).then(function () { toast("Funds entry deleted"); render(); });
      });
    });
  }
  function fundsView() {
    var d = db();
    var funds = d.funds.slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    var html = '<div class="view"><div class="card"><h3>💰 Add Funds to a Store</h3>' +
      '<label class="flabel">Store</label>' + storePickHtml("fdStore", d.stores, d.stores[0].id) +
      '<div id="fdBal" class="mt"></div>' +
      '<label class="flabel">Amount (R)</label><input class="finput" id="fdAmount" type="number" min="1" placeholder="e.g. 5000">' +
      '<label class="flabel">Date</label><input class="finput" id="fdDate" type="date" value="' + todayStr() + '">' +
      '<div class="btn-row"><button class="btn" id="fdAdd">Add Funds</button></div></div>';
    html += '<div class="card"><h3>🔁 Direct Transfer (Owner)</h3>' +
      '<label class="flabel">From Store</label>' + storePickHtml("dtFrom", d.stores, d.stores[0].id) +
      '<label class="flabel">To Store</label>' + storePickHtml("dtTo", d.stores, d.stores[0].id) +
      '<label class="flabel">Amount (R)</label><input class="finput" id="dtAmount" type="number" min="1" placeholder="e.g. 2000">' +
      '<label class="flabel">Date</label><input class="finput" id="dtDate" type="date" value="' + todayStr() + '">' +
      '<div id="dtErr"></div>' +
      '<div class="btn-row"><button class="btn secondary" id="dtGo">Transfer Now</button></div></div>';
    html += '<div class="section-title">Funds History</div>';
    if (!funds.length) html += '<div class="empty"><span class="big">💰</span>No funds added yet.</div>';
    html += funds.map(function (f) {
      return '<div class="list-row"><div class="lr-top"><span class="lr-title">' + esc(storeName(f.storeId)) + '</span>' +
        '<span class="lr-amt pos">+ ' + fmtR(f.amount) + '</span></div>' +
        '<div class="lr-sub">By ' + esc(f.byEmail) + " · " + fmtDate(f.date) + "</div>" +
        fundDelBtnHtml(f.id) +
        "</div>";
    }).join("");
    return html + "</div>";
  }
  function bindFunds() {
    bindFundDelete();
    var bal = $("#fdBal");
    function showBal() {
      var st = D.computeStoreStats(db(), pickVal("fdStore"));
      if (st) bal.innerHTML = '<div class="kv"><span class="mut">Available Balance</span><b>' + fmtR(st.balance) + '</b></div>' +
        '<div class="kv"><span class="owes">Owes ' + fmtR(st.owes) + '</span><span class="gets">Gets ' + fmtR(st.gets) + "</span></div>";
    }
    bindStorePicker("fdStore", showBal); showBal();
    bindStorePicker("dtFrom"); bindStorePicker("dtTo");
    $("#fdAdd").addEventListener("click", function () {
      var amt = parseFloat($("#fdAmount").value);
      if (!amt || amt <= 0) { toast("Please enter a valid amount"); return; }
      D.add("funds", { date: $("#fdDate").value || todayStr(), storeId: pickVal("fdStore"), amount: amt, byEmail: state.user.email })
        .then(function () { toast("Funds added ✔"); render(); });
    });
    $("#dtGo").addEventListener("click", function () {
      var from = pickVal("dtFrom"), to = pickVal("dtTo"), amt = parseFloat($("#dtAmount").value);
      if (from === to) { $("#dtErr").innerHTML = '<div class="err">From and To store cannot be the same.</div>'; return; }
      if (!amt || amt <= 0) { $("#dtErr").innerHTML = '<div class="err">Please enter a valid amount.</div>'; return; }
      D.add("transfers", { date: $("#dtDate").value || todayStr(), fromStoreId: from, toStoreId: to, amount: amt,
        requestedBy: state.user.email, status: "Approved", decidedBy: state.user.email })
        .then(function () { toast("Transfer done ✔"); render(); });
    });
  }

  /* ---------------- purchase form (Save Bill) ---------------- */
  function purchaseFormView() {
    var d = db();
    var payingId = isOwner() ? (state.pfStore || d.stores[0].id) : myStoreId();
    var st = D.computeStoreStats(d, payingId);
    // v20: each bill line is two rows — the item NAME gets its
    // own full-width row (media + name + delete) so the full
    // name and the full-width suggestion list are readable;
    // Qty / Rate / Total sit on the row below with labels.
    var itemsHtml = state.billItems.map(function (it, i) {
      return '<div class="item-line bill-line">' +
        '<div class="line-main">' +
        lineMediaHtml("bill", i, it.name) +
        '<div class="combo"><input class="finput bi-name combo-input" data-i="' + i + '" placeholder="Item name" autocomplete="off" value="' + esc(it.name) + '">' +
        suggestListHtml("biList" + i) + "</div>" +
        '<button class="icon-btn bi-del" data-i="' + i + '" type="button" title="Remove item">×</button></div>' +
        '<div class="line-nums">' +
        '<label class="ln-field"><span>Qty</span><input class="finput bi-qty" data-i="' + i + '" type="number" min="0" step="any" placeholder="Qty" value="' + esc(it.qty) + '"></label>' +
        '<label class="ln-field"><span>Rate (buy price)</span><input class="finput bi-rate" data-i="' + i + '" type="number" min="0" step="any" placeholder="Rate" value="' + esc(it.rate != null && it.rate !== "" ? it.rate : (it.amount !== "" && it.amount != null && parseFloat(it.qty) ? purchaseItemRate(it) : "")) + '"></label>' +
        '<div class="ln-field"><span>Total</span><div class="line-total bi-total" data-i="' + i + '" aria-label="Line total">' + fmtR(billLineAmount(it)) + "</div></div>" +
        "</div></div>";
    }).join("");
    var total = state.billItems.reduce(function (a, i) { return a + billLineAmount(i); }, 0);

    return '<div class="view">' +
      (st ? '<button class="store-row" id="pfStoreCard"><span class="avatar">' + esc(initials(st.store.name)) + '</span>' +
        '<span><span class="sname">' + esc(st.store.name) + '</span><span class="ssub" style="display:block">Tap for full history</span></span>' +
        '<span class="sbal"><span class="amt">' + fmtR(st.balance) + '</span><span style="display:block">' +
        '<span class="owes">Owes ' + fmtR(st.owes) + '</span> <span class="gets">Gets ' + fmtR(st.gets) + "</span></span></span></button>" : "") +
      '<div class="card"><h3>🧾 Save Bill — New Purchase</h3>' +
      '<label class="flabel">Paying Store (payment cuts from here)</label>' +
      (isOwner() ? storePickHtml("pfStore", d.stores, payingId)
                 : '<input class="finput" value="' + esc(storeName(payingId)) + '" disabled>') +
      '<label class="flabel">Date</label><input class="finput" id="pfDate" type="date" value="' + ((state.pfDate && state.pfDateDay === todayStr()) ? state.pfDate : todayStr()) + '">' +
      '<label class="flabel">Bought For Store (stock goes here)</label>' + storePickHtml("pfFor", d.stores, state.pfFor || payingId) +
      '<label class="flabel">Supplier (Shop)</label><div class="combo">' +
        '<input class="finput combo-input" id="pfSupplier" placeholder="Type supplier name" autocomplete="off" value="' + esc(state.pfSupplier || "") + '">' +
        suggestListHtml("pfSupplierList") + "</div>" +
      '<p class="small mut" style="margin:6px 2px 0">Start typing to choose a saved supplier — a new name is saved with the bill.</p>' +
      '<label class="flabel">Items in this Bill</label>' +
      itemsHtml +
      '<input type="file" id="biImgCam" accept="image/*" capture="environment" style="display:none">' +
      '<button class="btn secondary small" id="pfAddItem" type="button">+ Add Item</button>' +
      '<div class="bill-total"><span>Bill Total</span><span>' + fmtR(total) + "</span></div>" +
      '<label class="flabel">Payment</label><div class="toggle" id="pfPayToggle">' +
        '<button data-pay="Cash" class="' + (state.payMode === "Cash" ? "on" : "") + '">💵 Cash</button>' +
        '<button data-pay="Online" class="' + (state.payMode === "Online" ? "on" : "") + '">🏦 Online</button></div>' +
      '<label class="flabel">Receipt Photo</label>' +
      '<div class="photo-box">' +
      (state.pfReceipt
        ? '<img class="photo-preview" id="pfPreview" src="' + state.pfReceipt + '" alt="Receipt photo — tap to view full size">' +
          '<div class="photo-actions">' +
          '<button class="btn secondary" id="pfReplace" type="button">🔄 Replace</button>' +
          '<button class="btn red" id="pfRemove" type="button">🗑️ Remove</button></div>'
        : '<div class="photo-actions">' +
          '<button class="btn" id="pfCamBtn" type="button">📷 Camera</button>' +
          '<button class="btn secondary" id="pfUpBtn" type="button">🖼️ Upload Photo</button></div>') +
      '<p class="photo-help">The photo is saved with this bill in the app database — the owner can see it too.</p>' +
      '<input type="file" id="pfCamInput" accept="image/*" capture="environment" style="display:none">' +
      '<input type="file" id="pfUpInput" accept="image/*" style="display:none">' +
      "</div>" +
      '<label class="flabel">Notes</label><textarea class="finput" id="pfNotes" placeholder="Optional note">' + esc(state.pfNotes || "") + "</textarea>" +
      '<div id="pfErr"></div>' +
      '<div class="btn-row"><button class="btn" id="pfSave">Save Bill</button></div>' +
      "</div></div>";
  }
  function readBillForm() {
    state.billItems = state.billItems.map(function (it, i) {
      var n = document.querySelector('.bi-name[data-i="' + i + '"]');
      var q = document.querySelector('.bi-qty[data-i="' + i + '"]');
      var r = document.querySelector('.bi-rate[data-i="' + i + '"]');
      var next = {
        name: n ? n.value : it.name,
        qty: q ? q.value : it.qty,
        rate: r ? r.value : it.rate,
        amount: it.amount
      };
      next.amount = billLineAmount(next);
      return next;
    });
    if (document.getElementById("pk-pfStore")) state.pfStore = pickerVals.pfStore;
    if (document.getElementById("pk-pfFor")) state.pfFor = pickerVals.pfFor;
    var sup = $("#pfSupplier"); if (sup) state.pfSupplier = sup.value;
    var dt = $("#pfDate"); if (dt) { state.pfDate = dt.value; state.pfDateDay = todayStr(); }
    var nt = $("#pfNotes"); if (nt) state.pfNotes = nt.value;
  }
  function bindPurchaseForm() {
    var card = $("#pfStoreCard");
    if (card) card.addEventListener("click", function () {
      state.storeId = isOwner() ? (state.pfStore || db().stores[0].id) : myStoreId();
      state.view = "store"; render(); window.scrollTo(0, 0);
    });
    function refreshBillTotals(changedIndex) {
      var total = state.billItems.reduce(function (a, i) { return a + billLineAmount(i); }, 0);
      if (changedIndex != null) {
        var rowTotal = document.querySelector('.bi-total[data-i="' + changedIndex + '"]');
        if (rowTotal) rowTotal.textContent = fmtR(billLineAmount(state.billItems[changedIndex]));
      }
      var el = document.querySelector(".bill-total span:last-child");
      if (el) el.textContent = fmtR(total);
    }
    document.querySelectorAll(".bi-name,.bi-qty,.bi-rate").forEach(function (inp) {
      inp.addEventListener("input", function () {
        readBillForm();
        refreshBillTotals(+inp.getAttribute("data-i"));
        if (inp.classList.contains("bi-name")) refreshLineMedia("bill", +inp.getAttribute("data-i"));
      });
    });
    document.querySelectorAll(".bi-name").forEach(function (inp) {
      bindAutocomplete(inp, document.getElementById("biList" + inp.getAttribute("data-i")), function () {
        // Suggestions follow the "Bought For" store — its stock lives there.
        return itemNames(pickVal("pfFor") || state.pfFor || (isOwner() ? null : myStoreId()));
      }, function () {
        readBillForm();
        refreshBillTotals(+inp.getAttribute("data-i"));
        refreshLineMedia("bill", +inp.getAttribute("data-i"));
      });
    });
    var biImg = $("#biImgCam");
    if (biImg) biImg.addEventListener("change", function () {
      handleItemImageFile("bill", biImg.files && biImg.files[0]);
      biImg.value = "";
    });
    document.querySelectorAll(".bi-del").forEach(function (b) {
      b.addEventListener("click", function () {
        readBillForm();
        state.billItems.splice(+b.getAttribute("data-i"), 1);
        if (!state.billItems.length) state.billItems = [{ name: "", qty: "", rate: "", amount: "" }];
        render();
      });
    });
    var add = $("#pfAddItem");
    if (add) add.addEventListener("click", function () {
      readBillForm(); state.billItems.push({ name: "", qty: "", rate: "", amount: "" }); render();
    });
    bindStorePicker("pfStore", function () { readBillForm(); render(); });
    bindStorePicker("pfFor", function () { readBillForm(); });
    var sup = $("#pfSupplier");
    if (sup) {
      sup.addEventListener("input", function () { state.pfSupplier = sup.value; });
      sup.addEventListener("change", function () { readBillForm(); });
      bindAutocomplete(sup, $("#pfSupplierList"), supplierNames, function (value) {
        state.pfSupplier = value;
      });
    }
    document.querySelectorAll("#pfPayToggle button").forEach(function (b) {
      b.addEventListener("click", function () { readBillForm(); state.payMode = b.getAttribute("data-pay"); render(); });
    });
    function handlePhotoFile(file) {
      if (!file) return;
      toast("Processing photo…");
      compressImageFile(file, function (err, url) {
        if (err) { toast(err.message || "Photo could not be added."); return; }
        readBillForm(); state.pfReceipt = url; render();
        toast("Photo added ✔");
      });
    }
    [["#pfCamInput", "#pfCamBtn"], ["#pfUpInput", "#pfUpBtn"]].forEach(function (pair) {
      var inp = $(pair[0]), btn = $(pair[1]);
      if (inp) inp.addEventListener("change", function () {
        handlePhotoFile(inp.files && inp.files[0]);
        inp.value = ""; // allow picking the same photo again later
      });
      if (btn) btn.addEventListener("click", function () { readBillForm(); if (inp) inp.click(); });
    });
    var rep = $("#pfReplace");
    if (rep) rep.addEventListener("click", function () {
      readBillForm();
      var inp = $("#pfUpInput");
      if (inp) inp.click();
    });
    var rem = $("#pfRemove");
    if (rem) rem.addEventListener("click", function () {
      readBillForm(); state.pfReceipt = ""; render();
    });
    var prev = $("#pfPreview");
    if (prev) prev.addEventListener("click", function () { openLightbox(state.pfReceipt); });
    $("#pfSave").addEventListener("click", function () {
      readBillForm();
      var items = state.billItems
        .filter(function (i) { return cleanName(i.name) && (parseFloat(i.qty) > 0 || billLineAmount(i) > 0); })
        .map(function (i) {
          var qty = parseFloat(i.qty) || 0;
          var rate = parseFloat(i.rate);
          if (!isFinite(rate)) rate = purchaseItemRate(i);
          return { name: cleanName(i.name), qty: qty, rate: rate, amount: Math.round(qty * rate * 100) / 100 };
        });
      var err = $("#pfErr");
      if (!items.length) { err.innerHTML = '<div class="err">Add at least one item with a name.</div>'; return; }
      var total = items.reduce(function (a, i) { return a + i.amount; }, 0);
      if (total <= 0) { err.innerHTML = '<div class="err">Bill total must be more than R 0.</div>'; return; }
      var payingId = isOwner() ? (state.pfStore || db().stores[0].id) : myStoreId();
      var forId = state.pfFor || payingId;
      var billNo = D.makeBillNo(new Date());
      var rec = {
        date: state.pfDate || todayStr(), storeId: payingId, forStoreId: forId,
        buyerEmail: state.user.email, supplier: cleanName(state.pfSupplier || ""),
        items: items, total: total, paymentMode: state.payMode,
        receiptPhoto: state.pfReceipt || "", notes: state.pfNotes || "",
        status: "In Stock", billNo: billNo, clientId: D.uid("c")
      };
      D.add("purchases", rec).then(function (saved) {
        var jobs = [];
        if (forId !== payingId) {
          // Beneficiary store owes the paying store.
          items.forEach(function (it) {
            jobs.push(D.add("dues", {
              date: rec.date, debtorStoreId: forId, creditorStoreId: payingId,
              amount: it.amount, item: it.name, qty: it.qty, status: "Pending",
              paidAmount: 0, payments: [],
              purchaseId: saved.id, createdBy: state.user.email, settledDate: ""
            }));
          });
        }
        return Promise.all(jobs);
      }).then(function () {
        // New typed SUPPLIER names join their catalogue on save.
        // Item names deliberately do NOT (v20: catalogue is explicit).
        return ensureSupplierCatalogue(rec.supplier);
      }).then(function () {
        state.billItems = [{ name: "", qty: "", rate: "", amount: "" }];
        state.pfReceipt = ""; state.pfNotes = ""; state.pfDate = null; state.pfDateDay = null;
        toast("Bill saved ✔ " + billNo);
        state.view = "purchases"; render();
      });
    });
  }

  /* ---------------- purchases list ---------------- */
  function canSeePurchase(p) {
    if (isOwner()) return true;
    return p.storeId === myStoreId() || p.forStoreId === myStoreId();
  }
  function purchasesView() {
    var toggle = '<div class="toggle" id="puMode">' +
      '<button data-pumode="list" class="' + (state.purchMode !== "supplier" ? "on" : "") + '">🧾 All Purchases</button>' +
      '<button data-pumode="supplier" class="' + (state.purchMode === "supplier" ? "on" : "") + '">🏭 By Supplier</button></div>';
    if (state.purchMode === "supplier") return '<div class="view">' + toggle + bySupplierHtml() + "</div>";
    var d = db();
    var list = d.purchases.filter(canSeePurchase);
    if (state.purchaseSearch) {
      var q = state.purchaseSearch.toLowerCase();
      list = list.filter(function (p) {
        return (p.billNo + " " + p.supplier + " " + itemsSummary(p)).toLowerCase().indexOf(q) >= 0;
      });
    }
    list.sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    var html = '<div class="view">' + toggle + '<input class="finput search-input" id="puSearch" placeholder="🔍 Search bill no, supplier, item…" value="' + esc(state.purchaseSearch) + '">';
    if (!list.length) html += '<div class="empty"><span class="big">🛒</span>No purchases found.</div>';
    html += list.map(function (p) { return purchaseRow(p); }).join("");
    return html + "</div>";
  }
  /* -------- Point 9: supplier-wise purchase history --------
     Pick a supplier and see every bill from them (scoped to
     the stores the signed-in role may see): totals up top,
     then the same tidy purchase cards as the main list. */
  function supplierPurchases(name) {
    var key = cleanName(name).toLowerCase();
    if (!key) return [];
    return db().purchases.filter(function (p) {
      return canSeePurchase(p) && cleanName(p.supplier).toLowerCase() === key;
    }).sort(function (a, b) {
      return String(b.date || "").localeCompare(String(a.date || "")) ||
        String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });
  }
  function bySupplierHtml() {
    var name = cleanName(state.supName || "");
    var html = '<div class="card"><h3>🏭 Purchases by Supplier</h3>' +
      '<label class="flabel">Supplier</label><div class="combo">' +
      '<input class="finput combo-input" id="supPick" placeholder="Type supplier name" autocomplete="off" value="' + esc(state.supName || "") + '">' +
      suggestListHtml("supPickList") + "</div>";
    if (!name) {
      html += '<p class="small mut" style="margin-top:8px">Pick a supplier to see everything bought from them — when, how much, and how it was paid.</p></div>';
      return html;
    }
    var list = supplierPurchases(name);
    var wa = supplierWhatsApp(name);
    var totSpent = list.reduce(function (a, p) { return a + (+p.total || 0); }, 0);
    var totQty = list.reduce(function (a, p) {
      return a + (p.items || []).reduce(function (x, it) { return x + (+it.qty || 0); }, 0);
    }, 0);
    html += '<div class="pgrid" style="margin-top:12px">' +
      '<div class="pcell"><span class="plabel">Total Spent</span><span class="pval">' + fmtR(totSpent) + "</span></div>" +
      '<div class="pcell"><span class="plabel">Bills</span><span class="pval">' + list.length + "</span></div>" +
      '<div class="pcell"><span class="plabel">Items Qty</span><span class="pval">' + formatQty(totQty) + "</span></div>" +
      '<div class="pcell"><span class="plabel">WhatsApp</span><span class="pval">' +
      (wa ? esc(wa) + ' <a class="link-btn" target="_blank" rel="noopener" href="https://wa.me/' + wa + '">📲 Chat</a>' : "Not saved") +
      "</span></div></div></div>";
    if (!list.length) html += '<div class="empty"><span class="big">🏭</span>No purchases from ' + esc(name) + " yet.</div>";
    html += list.map(function (p) { return purchaseRow(p); }).join("");
    return html;
  }
  /* ---------------- purchase card (shared layout) ---------------- */
  function emailShort(email) {
    if (!email) return "—";
    var at = String(email).indexOf("@");
    return at > 0 ? String(email).slice(0, at) : String(email);
  }
  function purchaseTitle(p) {
    var items = p.items || [];
    if (items.length <= 1) return itemsSummary(p) || "Purchase";
    return "🧾 Bill · " + items.length + " items";
  }
  function purchaseItemsHtml(p) {
    var items = p.items || [];
    if (items.length <= 1) return "";
    return '<div class="pcard-items">' + items.map(function (i) {
      return '<div class="pitem"><span>' + esc(i.name) + " × " + esc(i.qty) + " @ " + fmtR(purchaseItemRate(i)) + '</span><span>' + fmtR(i.amount) + "</span></div>";
    }).join("") + "</div>";
  }
  function purchaseGridHtml(p) {
    function cell(label, valueHtml) {
      return '<div class="pcell"><span class="plabel">' + label + '</span><span class="pval">' + valueHtml + "</span></div>";
    }
    var cells = cell("Store", esc(storeName(p.forStoreId || p.storeId)));
    if (p.forStoreId && p.forStoreId !== p.storeId) cells += cell("Paid From", esc(storeName(p.storeId)));
    cells += cell("Supplier", esc(p.supplier || "—"));
    cells += cell("Date", esc(fmtDate(p.date)));
    cells += cell("Payment", esc(p.paymentMode || "—"));
    cells += cell("Bill No", esc(p.billNo || "—"));
    cells += cell("Bought By", '<span title="' + esc(p.buyerEmail || "") + '">' + esc(emailShort(p.buyerEmail)) + "</span>");
    if (p.receiptPhoto) {
      cells += '<div class="pcell"><span class="plabel">Receipt</span><span class="pval">' +
        '<img class="receipt-thumb" data-photo-pid="' + p.id + '" src="' + p.receiptPhoto + '" alt="Receipt photo — tap to view">' +
        "</span></div>";
    }
    return '<div class="pgrid">' + cells + "</div>";
  }
  function purchaseStatusBadge(p) {
    return '<span class="badge ' + (p.status === "In Stock" ? "instock" : "grey") + '">' + esc(p.status) + "</span>";
  }
  // Compact purchase card used inside a store's Full History — same
  // labelled-grid treatment as the Purchases list card.
  function purchaseHistoryCard(r) {
    var p = r.purchase;
    var isReceived = String(r.kind).indexOf("Stock Received") === 0;
    return '<div class="list-row pcard">' +
      '<div class="pcard-top"><span class="pcard-title">' + esc(purchaseTitle(p)) + "</span>" +
      (r.amt ? '<span class="lr-amt ' + (r.amt > 0 ? "pos" : "neg") + '">' + (r.amt > 0 ? "+" : "−") + " " + fmtR(Math.abs(r.amt)) + "</span>" : "") +
      "</div>" +
      purchaseItemsHtml(p) +
      '<div class="pcard-meta"><span class="badge ' + (isReceived ? "purple" : "grey") + '">' + (isReceived ? "Stock Received" : "Purchase") + "</span> " + purchaseStatusBadge(p) + "</div>" +
      purchaseGridHtml(p) +
      "</div>";
  }
  function purchaseRow(p) {
    var mine = isOwner() || p.storeId === myStoreId();
    var html = '<div class="list-row pcard">' +
      '<div class="pcard-top"><span class="pcard-title">' + esc(purchaseTitle(p)) + '</span>' +
      '<span class="pcard-amt">' + fmtR(p.total) + "</span></div>" +
      purchaseItemsHtml(p) +
      '<div class="pcard-meta">' + purchaseStatusBadge(p) + "</div>" +
      purchaseGridHtml(p) +
      (p.notes ? '<div class="pcard-notes">📝 ' + esc(p.notes) + "</div>" : "");
    if (isOwner()) {
      html += '<div class="btn-row"><button class="btn secondary small" data-pstatus="' + p.id + '">Change Status</button>' +
        '<button class="btn red small" data-pdel="' + p.id + '">Delete</button></div>';
    } else if (mine) {
      html += '<div class="btn-row"><button class="btn secondary small" data-reqedit="' + p.id + '">Request Edit</button>' +
        '<button class="btn secondary small" data-reqdel="' + p.id + '">Request Delete</button></div>';
    }
    if (state.reqPanel && state.reqPanel.recordId === p.id) html += reqPanelHtml(p);
    return html + "</div>";
  }
  function reqPanelHtml(p) {
    var rp = state.reqPanel;
    var inner = "";
    if (rp.type === "Edit Record") {
      inner = '<label class="flabel">New Status</label><select class="finput" id="rpStatus">' +
        ["In Stock", "Sold", "Returned", "Damaged"].map(function (s) {
          return '<option' + (p.status === s ? " selected" : "") + ">" + s + "</option>";
        }).join("") + "</select>";
    } else {
      inner = '<p class="small mut">Ask the owner to delete bill ' + esc(p.billNo) + " (" + fmtR(p.total) + ").</p>";
    }
    return '<div class="mt">' + inner +
      '<label class="flabel">Reason / Note</label><input class="finput" id="rpNote" placeholder="Why?">' +
      '<div class="btn-row"><button class="btn green small" id="rpSend">Send Request</button>' +
      '<button class="btn secondary small" id="rpCancel">Cancel</button></div></div>';
  }
  function bindPurchases() {
    bindPhotoThumbs();
    document.querySelectorAll("[data-pumode]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.purchMode = b.getAttribute("data-pumode");
        state.reqPanel = null;
        render();
      });
    });
    var supPick = $("#supPick");
    if (supPick) {
      bindAutocomplete(supPick, $("#supPickList"), supplierNames, function (value) {
        state.supName = value;
        render();
      });
      supPick.addEventListener("input", function () { state.supName = supPick.value; });
    }
    var s = $("#puSearch");
    if (s) s.addEventListener("input", function () {
      state.purchaseSearch = s.value;
      var pos = s.selectionStart; render();
      var n = $("#puSearch"); n.focus(); n.setSelectionRange(pos, pos);
    });
    document.querySelectorAll("[data-pdel]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-pdel");
        D.remove("purchases", id).then(function () {
          // also remove dues created by this purchase
          var jobs = db().dues.filter(function (x) { return x.purchaseId === id; })
            .map(function (x) { return D.remove("dues", x.id); });
          return Promise.all(jobs);
        }).then(function () { toast("Purchase deleted"); render(); });
      });
    });
    document.querySelectorAll("[data-pstatus]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-pstatus");
        var p = db().purchases.filter(function (x) { return x.id === id; })[0];
        var order = ["In Stock", "Sold", "Returned", "Damaged"];
        var next = order[(order.indexOf(p.status) + 1) % order.length];
        D.update("purchases", id, { status: next }).then(function () { toast("Status → " + next); render(); });
      });
    });
    document.querySelectorAll("[data-reqdel]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.reqPanel = { type: "Delete Record", recordId: b.getAttribute("data-reqdel") }; render();
      });
    });
    document.querySelectorAll("[data-reqedit]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.reqPanel = { type: "Edit Record", recordId: b.getAttribute("data-reqedit") }; render();
      });
    });
    var cancel = $("#rpCancel");
    if (cancel) cancel.addEventListener("click", function () { state.reqPanel = null; render(); });
    var send = $("#rpSend");
    if (send) send.addEventListener("click", function () {
      var rp = state.reqPanel;
      var p = db().purchases.filter(function (x) { return x.id === rp.recordId; })[0];
      var payload = { coll: "purchases", recordId: rp.recordId, label: "Bill " + p.billNo + " · " + fmtR(p.total) };
      if (rp.type === "Edit Record") payload.patch = { status: $("#rpStatus").value };
      D.add("requests", {
        type: rp.type, target: "Purchase", targetId: rp.recordId, storeId: p.storeId,
        requestedBy: state.user.email, details: $("#rpNote").value || rp.type + " for bill " + p.billNo,
        payload: payload, status: "Pending", decidedBy: ""
      }).then(function () { state.reqPanel = null; toast("Request sent to owner ✔"); render(); });
    });
  }

  /* ---------------- transfers ---------------- */
  function transferView() {
    var d = db(), sid = myStoreId();
    var others = d.stores.filter(function (s) { return s.id !== sid; });
    var myTr = d.transfers.filter(function (t) { return t.fromStoreId === sid || t.toStoreId === sid; })
      .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    var html = '<div class="view"><div class="card"><h3>🔁 Request a Transfer</h3>' +
      '<p class="small mut">Money moves only after the owner approves your request.</p>' +
      '<label class="flabel">From</label><input class="finput" value="' + esc(storeName(sid)) + '" disabled>' +
      '<label class="flabel">To Store</label>' + storePickHtml("trTo", others, others.length ? others[0].id : null) +
      '<label class="flabel">Amount (R)</label><input class="finput" id="trAmount" type="number" min="1" placeholder="e.g. 1500">' +
      '<label class="flabel">Date</label><input class="finput" id="trDate" type="date" value="' + todayStr() + '">' +
      '<div id="trErr"></div>' +
      '<div class="btn-row"><button class="btn" id="trSend">Send Request</button></div></div>' +
      '<div class="section-title">My Transfers</div>';
    if (!myTr.length) html += '<div class="empty"><span class="big">🔁</span>No transfers yet.</div>';
    html += myTr.map(function (t) {
      return '<div class="list-row"><div class="lr-top"><span class="lr-title">' +
        esc(storeName(t.fromStoreId)) + " → " + esc(storeName(t.toStoreId)) + '</span>' +
        '<span class="lr-amt">' + fmtR(t.amount) + '</span></div>' +
        '<div class="lr-sub">' + fmtDate(t.date) + " · requested by " + esc(t.requestedBy) + "</div>" +
        '<div class="mt"><span class="badge ' + statusClass(t.status) + '">' + esc(t.status) + "</span></div></div>";
    }).join("");
    return html + "</div>";
  }
  function statusClass(s) {
    return s === "Approved" ? "approved" : s === "Rejected" ? "rejected" : s === "Settled" ? "settled" : "pending";
  }
  function bindTransfer() {
    bindStorePicker("trTo");
    $("#trSend").addEventListener("click", function () {
      var to = pickVal("trTo"), amt = parseFloat($("#trAmount").value);
      if (to === myStoreId()) { $("#trErr").innerHTML = '<div class="err">You cannot transfer to your own store.</div>'; return; }
      if (!amt || amt <= 0) { $("#trErr").innerHTML = '<div class="err">Please enter a valid amount.</div>'; return; }
      D.add("requests", {
        type: "Funds Transfer", target: "Transfer", targetId: "", storeId: myStoreId(),
        requestedBy: state.user.email,
        details: "Transfer " + fmtR(amt) + " from " + storeName(myStoreId()) + " to " + storeName(to),
        payload: { fromStoreId: myStoreId(), toStoreId: to, amount: amt, date: $("#trDate").value || todayStr() },
        status: "Pending", decidedBy: ""
      }).then(function () { toast("Transfer request sent ✔"); render(); });
    });
  }

  /* ---------------- approvals (owner) ---------------- */
  function approvalsView() {
    var d = db();
    var reqs = d.requests.filter(function (r) { return r.status === "Pending"; });
    var trs = d.transfers.filter(function (t) { return t.status === "Pending"; });
    var html = '<div class="view"><div class="section-title">Transfer Requests</div>';
    if (!trs.length) html += '<div class="empty">No pending transfer requests.</div>';
    html += trs.map(function (t) {
      return '<div class="list-row"><div class="lr-top"><span class="lr-title">' +
        esc(storeName(t.fromStoreId)) + " → " + esc(storeName(t.toStoreId)) + '</span>' +
        '<span class="lr-amt">' + fmtR(t.amount) + '</span></div>' +
        '<div class="lr-sub">Requested by ' + esc(t.requestedBy) + " · " + fmtDate(t.date) + "</div>" +
        '<div class="btn-row"><button class="btn green small" data-tappr="' + t.id + '">Approve</button>' +
        '<button class="btn red small" data-trej="' + t.id + '">Reject</button></div></div>';
    }).join("");
    html += '<div class="section-title">Other Requests</div>';
    if (!reqs.length) html += '<div class="empty">No pending requests.</div>';
    html += reqs.map(function (r) {
      return '<div class="list-row"><div class="lr-top"><span class="lr-title">' + esc(r.type) + '</span>' +
        '<span class="badge purple">' + esc(storeName(r.storeId)) + "</span></div>" +
        '<div class="lr-sub">' + esc(r.details) + "\nBy " + esc(r.requestedBy) + " · " + fmtDateTime(r.createdAt) + "</div>" +
        '<div class="btn-row"><button class="btn green small" data-rappr="' + r.id + '">Approve & Apply</button>' +
        '<button class="btn red small" data-rrej="' + r.id + '">Reject</button></div></div>';
    }).join("");
    return html + "</div>";
  }
  function applyRequest(r) {
    var p = r.payload || {};
    if (r.type === "Place Load") {
      return D.add("funds", { date: todayStr(), storeId: p.storeId || r.storeId, amount: +p.amount || 0,
        byEmail: r.requestedBy, viaRequest: r.id });
    }
    if (r.type === "Funds Transfer") {
      return D.add("transfers", { date: p.date || todayStr(), fromStoreId: p.fromStoreId, toStoreId: p.toStoreId,
        amount: +p.amount || 0, requestedBy: r.requestedBy, status: "Approved", decidedBy: state.user.email });
    }
    if (r.type === "Due Return" && p.dueId) {
      // A manager asked to record money returned (wapis) against a
      // due. Apply it against the CURRENT record so partial returns
      // stack correctly even if other returns landed meanwhile.
      var du = db().dues.filter(function (x) { return x.id === p.dueId; })[0];
      if (!du) return Promise.resolve();
      var paid = (+du.paidAmount || 0) + (+p.amount || 0);
      var patch = { paidAmount: paid,
        payments: (du.payments || []).concat([{ amount: +p.amount || 0, date: p.date || todayStr(), by: r.requestedBy }]) };
      if (paid >= (+du.amount || 0)) { patch.status = "Settled"; patch.settledDate = p.date || todayStr(); }
      return D.update("dues", du.id, patch);
    }
    if (r.type === "Item Image Change" && p.coll && p.recordId && p.patch) {
      // A non-owner asked to change a catalogue item's photo;
      // approval applies the new image to the item record.
      return D.update(p.coll, p.recordId, p.patch);
    }
    if (r.type === "Delete Record" && p.coll && p.recordId) {
      return D.remove(p.coll, p.recordId);
    }
    if (r.type === "Edit Record" && p.coll && p.recordId && p.patch) {
      return D.update(p.coll, p.recordId, p.patch);
    }
    return Promise.resolve();
  }
  function bindApprovals() {
    document.querySelectorAll("[data-tappr]").forEach(function (b) {
      b.addEventListener("click", function () {
        D.update("transfers", b.getAttribute("data-tappr"), { status: "Approved", decidedBy: state.user.email })
          .then(function () { toast("Transfer approved ✔"); render(); });
      });
    });
    document.querySelectorAll("[data-trej]").forEach(function (b) {
      b.addEventListener("click", function () {
        D.update("transfers", b.getAttribute("data-trej"), { status: "Rejected", decidedBy: state.user.email })
          .then(function () { toast("Transfer rejected"); render(); });
      });
    });
    document.querySelectorAll("[data-rappr]").forEach(function (b) {
      b.addEventListener("click", function () {
        var r = db().requests.filter(function (x) { return x.id === b.getAttribute("data-rappr"); })[0];
        applyRequest(r)
          .then(function () { return D.update("requests", r.id, { status: "Approved", decidedBy: state.user.email }); })
          .then(function () { toast("Request approved & applied ✔"); render(); });
      });
    });
    document.querySelectorAll("[data-rrej]").forEach(function (b) {
      b.addEventListener("click", function () {
        D.update("requests", b.getAttribute("data-rrej"), { status: "Rejected", decidedBy: state.user.email })
          .then(function () { toast("Request rejected"); render(); });
      });
    });
  }

  /* ---------------- my requests + place load ---------------- */
  function myRequestsView() {
    var d = db();
    var mine = d.requests.filter(function (r) { return r.requestedBy === state.user.email; })
      .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    var html = '<div class="view">';
    if (!isStock()) {
      html += '<div class="card"><h3>💰 Place Load — Request Funds</h3>' +
        '<p class="small mut">Ask the owner to add funds' + (isOwner() ? "" : " to your store") + ".</p>" +
        (isOwner() ? "" : '<label class="flabel">Amount (R)</label><input class="finput" id="plAmount" type="number" min="1" placeholder="e.g. 5000">' +
        '<label class="flabel">Note</label><input class="finput" id="plNote" placeholder="What is it for?">' +
        '<div class="btn-row"><button class="btn" id="plSend">Send Place Load Request</button></div>') +
        "</div>";
    }
    html += '<div class="section-title">My Requests</div>';
    if (!mine.length) html += '<div class="empty"><span class="big">📨</span>No requests yet.</div>';
    html += mine.map(function (r) {
      return '<div class="list-row"><div class="lr-top"><span class="lr-title">' + esc(r.type) + '</span>' +
        '<span class="badge ' + statusClass(r.status) + '">' + esc(r.status) + "</span></div>" +
        '<div class="lr-sub">' + esc(r.details) + " · " + fmtDateTime(r.createdAt) +
        (r.decidedBy ? "\nDecided by " + esc(r.decidedBy) : "") + "</div></div>";
    }).join("");
    return html + "</div>";
  }
  /* ---------------- dues ----------------
     A due is pure money between stores: one store TOOK an
     amount from another (Liye), some may have been RETURNED
     (Wapis), and the rest is still owing (Baqi). No items,
     no quantities, no stock — ever. paidAmount + payments[]
     track the returns; the card shows the three figures plus
     a full History of every movement. */
  function duePaid(du) { return +du.paidAmount || 0; }
  function dueRemaining(du) { return Math.max(0, (+du.amount || 0) - duePaid(du)); }
  function dueStatusLabel(du) {
    if (du.status === "Settled" || dueRemaining(du) <= 0) return "Settled";
    return duePaid(du) > 0 ? "Partly Returned" : "Open";
  }
  function recordDueReturn(du, amt, date) {
    var paid = duePaid(du) + amt;
    var patch = { paidAmount: paid,
      payments: (du.payments || []).concat([{ amount: amt, date: date, by: state.user.email }]) };
    if (paid >= (+du.amount || 0)) { patch.status = "Settled"; patch.settledDate = date; }
    return D.update("dues", du.id, patch);
  }
  function dueCardHtml(du) {
    var paid = duePaid(du), rem = dueRemaining(du), lbl = dueStatusLabel(du);
    var canReturn = rem > 0 && (isOwner() || du.creditorStoreId === myStoreId());
    var html = '<div class="list-row due-card">' +
      '<div class="lr-top"><span class="lr-title">' +
      esc(storeName(du.debtorStoreId)) + ' <span class="mut">owes</span> ' + esc(storeName(du.creditorStoreId)) + '</span>' +
      '<span class="badge ' + (lbl === "Settled" ? "settled" : "pending") + '">' + lbl + "</span></div>" +
      '<div class="due-amounts">' +
      '<div class="due-amt"><span class="plabel">Liye · Taken</span><span class="due-val">' + fmtR(du.amount) + "</span></div>" +
      '<div class="due-amt"><span class="plabel">Wapis · Returned</span><span class="due-val pos">' + fmtR(paid) + "</span></div>" +
      '<div class="due-amt"><span class="plabel">Baqi · Remaining</span><span class="due-val' + (rem > 0 ? " neg" : "") + '">' + fmtR(rem) + "</span></div>" +
      "</div>" +
      '<div class="lr-sub">' + fmtDate(du.date) +
      (du.settledDate ? " · Settled " + fmtDate(du.settledDate) : "") + "</div>";
    // History: every money movement on this due, in order —
    // the amount taken, each return, ending at the Baqi.
    // (Legacy dues may carry item/qty fields from cross-store
    // purchases; they are never rendered — dues are money only.)
    html += '<div class="due-history"><div class="due-hist-title">📜 History</div>' +
      '<div class="due-hist-row">➕ Liye · Taken — ' + fmtR(du.amount) + " · " + fmtDate(du.date) + "</div>" +
      (du.payments || []).map(function (py) {
        return '<div class="due-hist-row">↩ Wapis · Returned — ' + fmtR(py.amount) + " · " + fmtDate(py.date) + "</div>";
      }).join("") +
      '<div class="due-hist-row due-hist-final">Baqi · Remaining — ' + fmtR(rem) + "</div></div>";
    if (canReturn) {
      html += '<div class="btn-row"><button class="btn green small" data-return="' + du.id + '">↩ Record Return / Wapis</button></div>';
    }
    if (state.duePanel === du.id) {
      html += '<div class="mt">' +
        '<label class="flabel">Return Amount (R)</label><input class="finput" id="dueAmt" type="number" min="1" max="' + rem + '" value="' + rem + '">' +
        '<label class="flabel">Date</label><input class="finput" id="dueDate" type="date" value="' + todayStr() + '">' +
        '<div id="dueErr"></div>' +
        '<div class="btn-row"><button class="btn green small" id="dueSave">Save Return</button>' +
        '<button class="btn secondary small" id="dueCancel">Cancel</button></div></div>';
    }
    return html + "</div>";
  }
  function duesView() {
    var d = db();
    var filter = state.dueStoreId;
    var list = d.dues.filter(function (du) {
      if (!isOwner() && !isStock()) return du.debtorStoreId === myStoreId() || du.creditorStoreId === myStoreId();
      if (filter !== "ALL") return du.debtorStoreId === filter || du.creditorStoreId === filter;
      return true;
    }).sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });

    var html = '<div class="view">';
    if (isOwner()) html += '<div class="mb">' + storePickHtml("duFilter", d.stores, filter, { includeAll: true, allLabel: "All Stores" }) + "</div>";
    if (isOwner()) {
      html += '<div class="card"><h3>🤝 Add a Due Manually</h3>' +
        '<label class="flabel">Store That Owes (Debtor)</label>' + storePickHtml("duDebtor", d.stores, d.stores[0].id) +
        '<label class="flabel">Store Owed To (Creditor)</label>' + storePickHtml("duCreditor", d.stores, d.stores[0].id) +
        '<label class="flabel">Amount (R)</label><input class="finput" id="duAmount" type="number" min="1" placeholder="Amount">' +
        '<label class="flabel">Date</label><input class="finput" id="duDate" type="date" value="' + todayStr() + '">' +
        '<div id="duErr"></div><div class="btn-row"><button class="btn" id="duAdd">Add Due</button></div></div>';
    }
    html += '<div class="section-title">Dues</div>';
    if (!list.length) html += '<div class="empty"><span class="big">🤝</span>No dues yet.</div>';
    html += list.map(dueCardHtml).join("");
    return html + "</div>";
  }
  function bindDues() {
    bindStorePicker("duFilter", function (v) { state.dueStoreId = v; render(); });
    bindStorePicker("duDebtor"); bindStorePicker("duCreditor");
    var add = $("#duAdd");
    if (add) add.addEventListener("click", function () {
      var deb = pickVal("duDebtor"), cre = pickVal("duCreditor");
      var amt = parseFloat($("#duAmount").value);
      if (deb === cre) { $("#duErr").innerHTML = '<div class="err">Debtor and creditor cannot be the same store.</div>'; return; }
      if (!amt || amt <= 0) { $("#duErr").innerHTML = '<div class="err">Enter a valid amount.</div>'; return; }
      D.add("dues", { date: $("#duDate").value || todayStr(), debtorStoreId: deb, creditorStoreId: cre, amount: amt,
        status: "Pending",
        paidAmount: 0, payments: [],
        purchaseId: "", createdBy: state.user.email, settledDate: "" })
        .then(function () { toast("Due added ✔"); render(); });
    });
    document.querySelectorAll("[data-return]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-return");
        state.duePanel = state.duePanel === id ? null : id;
        render();
      });
    });
    var dCancel = $("#dueCancel");
    if (dCancel) dCancel.addEventListener("click", function () { state.duePanel = null; render(); });
    var dSave = $("#dueSave");
    if (dSave) dSave.addEventListener("click", function () {
      var du = db().dues.filter(function (x) { return x.id === state.duePanel; })[0];
      if (!du) { state.duePanel = null; render(); return; }
      var amt = parseFloat($("#dueAmt").value);
      var date = $("#dueDate").value || todayStr();
      var rem = dueRemaining(du);
      if (!amt || amt <= 0) { $("#dueErr").innerHTML = '<div class="err">Enter a valid return amount.</div>'; return; }
      if (amt > rem) { $("#dueErr").innerHTML = '<div class="err">Return cannot be more than the Baqi (remaining) ' + fmtR(rem) + ".</div>"; return; }
      if (isOwner()) {
        recordDueReturn(du, amt, date).then(function () {
          state.duePanel = null;
          toast("Return recorded ✔ Baqi " + fmtR(rem - amt));
          render();
        });
      } else {
        D.add("requests", { type: "Due Return", target: "Due", targetId: du.id, storeId: myStoreId(),
          requestedBy: state.user.email,
          details: "Return " + fmtR(amt) + " (wapis) for due: " + storeName(du.debtorStoreId) + " owes " + storeName(du.creditorStoreId) +
            " · Liye " + fmtR(du.amount) + " · Baqi after return " + fmtR(rem - amt),
          payload: { dueId: du.id, amount: amt, date: date },
          status: "Pending", decidedBy: "" })
          .then(function () { state.duePanel = null; toast("Return request sent to owner ✔"); render(); });
      }
    });
  }

  /* ---------------- requests binding (place load) ---------------- */
  function bindRequests() {
    var send = $("#plSend");
    if (send) send.addEventListener("click", function () {
      var amt = parseFloat($("#plAmount").value);
      if (!amt || amt <= 0) { toast("Enter a valid amount"); return; }
      var note = $("#plNote").value.trim();
      D.add("requests", {
        type: "Place Load", target: "Funds", targetId: "", storeId: myStoreId(),
        requestedBy: state.user.email,
        details: "Place Load " + fmtR(amt) + " for " + storeName(myStoreId()) + (note ? " — " + note : ""),
        payload: { storeId: myStoreId(), amount: amt },
        status: "Pending", decidedBy: ""
      }).then(function () { toast("Place Load request sent ✔"); render(); });
    });
  }

  /* ---------------- flows / waybills ----------------
     Boxes shipped together form one FLOW (waybill). A flow is
     built as a DRAFT: boxes are saved one by one with the draft's
     id in their flowId, then "Make Flow" marks it done. When the
     FIRST box joins a draft, the flow takes that box's store and
     reserves the store's next flow number — a per-store sequence
     starting at 1001 (1001, 1002, …) — and is shown everywhere
     as "Flow 1001 · STORE NAME". The draft is a normal record in
     the flows collection, so it survives reloads and syncs like
     everything else. Boxes without a flowId are loose boxes,
     exactly as before. */
  function flowsArr() { return db().flows || []; }
  function flowById(id) { return flowsArr().filter(function (f) { return f.id === id; })[0] || null; }
  function boxById(id) { return db().boxes.filter(function (b) { return b.id === id; })[0] || null; }
  // Direct box/flow editing (v24, owner's order): the owner and
  // the stock role (Bula) edit boxes in place — no approval
  // request. Managers stay view-only. (Delete stays owner-only,
  // courier and Sent to Amazon keep their own rules.)
  function canEditBox() { return isOwner() || isStock(); }
  function draftFlow() { return flowsArr().filter(function (f) { return f.status === "draft"; })[0] || null; }
  function flowBoxes(flowId) {
    return db().boxes.filter(function (b) { return b.flowId === flowId; })
      .sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); });
  }
  // Next number in a store's sequence: 1001 + how many flows that
  // store already has (drafts included), so numbers never repeat
  // for a store.
  function nextFlowSeq(storeId, excludeId) {
    var used = flowsArr().filter(function (f) {
      return f.storeId === storeId && f.id !== excludeId;
    }).length;
    return 1001 + used;
  }
  function flowSeq(f) {
    if (!f) return null;
    if (f.seq != null) return f.seq;
    if (!f.storeId) return null;
    // Flow created before sequences existed: derive its number
    // from its place in the store's creation order.
    var earlier = flowsArr().filter(function (x) {
      return x.storeId === f.storeId && x.id !== f.id &&
        String(x.createdAt || "") <= String(f.createdAt || "");
    }).length;
    return 1001 + earlier;
  }
  // The one display string used everywhere a flow is named:
  // "Flow 1001 · AMZ CLICK" (just "Draft Flow" until the first
  // box has fixed the flow's store and number).
  function flowLabel(f) {
    if (!f) return "";
    var seq = flowSeq(f);
    if (seq == null) return f.status === "draft" ? "Draft Flow" : "Flow";
    return "Flow " + seq + " · " + storeName(f.storeId);
  }
  function flowLabelOf(box) {
    if (!box || !box.flowId) return "";
    var f = flowById(box.flowId);
    return f ? flowLabel(f) : "";
  }
  function canFlow() { return isOwner() || isStock(); }
  // "🚀 Sent to Amazon" dispatch (v20, owner's order): the flow
  // is sent by the OWNER or by the MANAGER OF THE FLOW'S STORE —
  // the stock person (Bula) packs the boxes but never dispatches,
  // and never sees the dispatch section at all.
  function canDispatch(f) {
    if (isOwner()) return true;
    if (isStock()) return false;
    return !!f && flowStoreId(f) === myStoreId();
  }
  // Courier charge recorded on a flow (0 = not recorded yet).
  function flowCourier(f) { return f && +f.courierAmount > 0 ? +f.courierAmount : 0; }
  // Courier is recorded by the owner, or by the manager of the
  // store the waybill belongs to. The stock person (who packs the
  // boxes) only views the amount — no add/edit controls.
  function canCourier(f) {
    if (isOwner()) return true;
    if (isStock()) return false;
    return !!f && flowStoreId(f) === myStoreId();
  }
  // Courier PRICES are visible only to the owner and to managers
  // (a manager only ever sees their own store's flows anyway).
  // The stock person must not see courier amounts anywhere —
  // not in flow details, list cards, totals, or store summaries.
  function canSeeCourier() { return !isStock(); }
  // The store a flow belongs to: its stamped storeId, falling back
  // to the store of its first box.
  function flowStoreId(f) {
    if (!f) return null;
    if (f.storeId) return f.storeId;
    var b = flowBoxes(f.id)[0];
    return b ? b.storeId : null;
  }
  // Owner & stock see every flow; a manager only sees flows of
  // their own store (stamped store, or any box inside is theirs).
  function canSeeFlow(f) {
    if (!f) return false;
    if (isOwner() || isStock()) return true;
    if (flowStoreId(f) === myStoreId()) return true;
    return flowBoxes(f.id).some(function (b) { return b.storeId === myStoreId(); });
  }
  // Safety net (v21): a COMPLETED flow with zero boxes is treated
  // as if it does not exist — it is hidden from the flows list,
  // the totals strip, home/store counts and its own detail view.
  // The record itself is left untouched here; only the owner's
  // Delete Waybill button (flow detail) removes records. Drafts
  // are exempt: an empty draft is just a waybill not started yet.
  function flowIsLive(f) {
    if (!f) return false;
    if (f.status !== "done") return true;
    return flowBoxes(f.id).length > 0;
  }
  // Sum of courier charges over a store's completed flows
  // (empty completed flows count for nothing — see flowIsLive).
  function storeCourierTotal(storeId) {
    return flowsArr().filter(function (f) {
      return f.status === "done" && flowIsLive(f) && flowStoreId(f) === storeId;
    }).reduce(function (a, f) { return a + flowCourier(f); }, 0);
  }
  function fmtKg(n) { return String(Math.round((+n || 0) * 10) / 10); }
  function flowStats(boxes) {
    var weight = 0, items = 0, storeIds = [];
    boxes.forEach(function (b) {
      weight += +b.weightKg || 0;
      D.parseBoxItems(b.items).forEach(function (it) { items += +it.qty || 0; });
      if (storeIds.indexOf(b.storeId) < 0) storeIds.push(b.storeId);
    });
    return { count: boxes.length, weight: weight, items: items, storeIds: storeIds };
  }
  // Display numbering (v24, owner's rule): box numbers RESTART
  // at 1 in every flow — a box's number is its 1-based place in
  // its flow's creation order, never a global sequence (Flow
  // 1002's first box is "Box 1", not "Box 3"). Loose boxes
  // number within the loose group the same way. This is purely
  // display-level, computed from the boxes' order — stored
  // records (including the typed boxNo) are never rewritten.
  function boxDisplayNo(b) {
    if (!b) return 1;
    var group = b.flowId
      ? flowBoxes(b.flowId)
      : looseBoxes();
    for (var i = 0; i < group.length; i++) if (group[i].id === b.id) return i + 1;
    return group.length + 1;
  }
  // All loose boxes (no flowId), in creation order.
  function looseBoxes() {
    return db().boxes.filter(function (x) { return !x.flowId; })
      .sort(function (a, c) { return String(a.createdAt || "").localeCompare(String(c.createdAt || "")); });
  }
  // Per-box WhatsApp share link — the same message the old
  // Packed Boxes list sent, with the per-flow display number.
  function boxWaUrl(b) {
    var fno = flowLabelOf(b);
    var msg = "📦 Box " + boxDisplayNo(b) + (fno ? "\nWaybill: " + fno : "") + "\nStore: " + storeName(b.storeId) +
      "\nWeight: " + b.weightKg + " kg\nSize: " + b.length + "×" + b.width + "×" + b.height + " cm" +
      "\nItems:\n" + boxItemsText(b) + "\nDate: " + fmtDate(b.date);
    var st = storeById(b.storeId);
    return "https://wa.me/" + (st && st.whatsapp ? st.whatsapp : "") + "?text=" + encodeURIComponent(msg);
  }
  // Whole-waybill WhatsApp share (v24): one message with the
  // waybill label, date and totals, then EVERY box in order
  // with its per-flow number, size, weight and items. Sent to
  // the flow store's WhatsApp number, same as the per-box share.
  function flowWaUrl(f) {
    var boxes = flowBoxes(f.id);
    var st = flowStats(boxes);
    var lines = ["🚚 " + flowLabel(f), "Date: " + fmtDate(f.date),
      "Boxes: " + st.count + " · Total weight: " + fmtKg(st.weight) + " kg"];
    boxes.forEach(function (b) {
      lines.push("");
      lines.push("📦 Box " + boxDisplayNo(b) + " — " + b.length + "×" + b.width + "×" + b.height + " cm · " + fmtKg(b.weightKg) + " kg");
      lines.push(boxItemsText(b));
    });
    var sid = flowStoreId(f);
    var store = sid ? storeById(sid) : null;
    var wa = store && store.whatsapp ? store.whatsapp : "";
    return "https://wa.me/" + wa + "?text=" + encodeURIComponent(lines.join("\n"));
  }
  // Labelled-grid card for one box (flow detail + loose-boxes
  // detail) — same visual language as the purchase card
  // (.pcard / .pgrid), with the per-box WhatsApp Share and, for
  // the owner, a Delete button. Layout (v24, owner's order):
  // the title carries "Box N" and the weight (each shown ONCE —
  // no Box No / Weight / Date grid cells; the date lives at
  // flow level), the grid keeps Dimensions + Store, and the
  // items render big (.items-lg) — they are the card's point.
  function boxCardHtml(b, inFlow) {
    function cell(label, valueHtml) {
      return '<div class="pcell"><span class="plabel">' + label + '</span><span class="pval">' + valueHtml + "</span></div>";
    }
    var items = D.parseBoxItems(b.items);
    var itemsHtml = items.length
      ? '<div class="pcard-items items-lg">' + items.map(function (i) {
          return '<div class="pitem"><span>' + esc(i.name) + '</span><span>× ' + esc(i.qty) + "</span></div>";
        }).join("") + "</div>"
      : "";
    return '<div class="list-row pcard">' +
      '<div class="pcard-top"><span class="pcard-title">📦 Box ' + boxDisplayNo(b) + '</span>' +
      '<span class="pcard-amt">' + esc(fmtKg(b.weightKg)) + " kg</span></div>" +
      '<div class="pgrid">' +
      cell("Dimensions", esc(b.length) + "×" + esc(b.width) + "×" + esc(b.height) + " cm") +
      cell("Store", esc(storeName(b.storeId))) +
      "</div>" + itemsHtml +
      '<div class="btn-row"><a class="btn wa small" style="text-decoration:none" target="_blank" rel="noopener" href="' + boxWaUrl(b) + '">WhatsApp Share</a>' +
      (canEditBox() ? '<button class="btn secondary small" data-boxedit="' + b.id + '">✏️ Edit</button>' : "") +
      (inFlow && canEditBox() ? '<button class="btn secondary small" data-boxremoveflow="' + b.id + '">↩ Remove from Flow</button>' : "") +
      (isOwner() ? '<button class="btn red small" data-boxdel="' + b.id + '">Delete</button>' : "") +
      "</div></div>";
  }

  function flowCardHtml(f) {
    var boxes = flowBoxes(f.id);
    var st = flowStats(boxes);
    var stores = st.storeIds.map(function (id) { return storeName(id); }).join(", ") || "—";
    return '<div class="list-row flow-card' + (state.flowJustMade === f.id ? " hl" : "") + '" data-flowopen="' + f.id + '">' +
      '<div class="lr-top"><span class="lr-title">🚚 ' + esc(flowLabel(f)) + '</span>' +
      '<span class="lr-amt">' + st.count + (st.count === 1 ? " box" : " boxes") + "</span></div>" +
      '<div class="lr-sub">' + esc(fmtDate(f.date)) + " · " + esc(stores) +
      "\n" + esc(fmtKg(st.weight)) + " kg total · " + st.items + " items" +
      (f.amazonSentAt ? "\n🚀 Sent to Amazon · " + esc(fmtDate(f.amazonSentAt)) : "") +
      (canSeeCourier() ? "\n🚚 Courier " + (flowCourier(f) > 0 ? esc(fmtR(flowCourier(f))) : "—") : "") +
      "</div>" +
      '<div class="small mut" style="margin-top:6px">Tap to see the boxes inside →</div></div>';
  }

  // Running summary shown inside the Pack a Box form while a
  // draft flow is being built — this panel IS the "this waybill"
  // list (v20: no separate draft card in the flows section).
  function draftPanelHtml(dr) {
    var boxes = flowBoxes(dr.id);
    var st = flowStats(boxes);
    var rows = boxes.map(function (b) {
      return '<div class="draft-row"><span>📦 Box ' + boxDisplayNo(b) + " — " + esc(fmtKg(b.weightKg)) + " kg</span>" +
        '<button type="button" class="icon-btn draft-x" data-draftdel="' + b.id + '" aria-label="Remove box from draft">✕</button></div>';
    }).join("");
    return '<div class="draft-panel"><div class="draft-head">📝 ' +
      esc(flowSeq(dr) != null ? flowLabel(dr) + " (Draft)" : "Draft Flow") + " — <b>" + st.count +
      (st.count === 1 ? " box" : " boxes") + "</b> · <b>" + esc(fmtKg(st.weight)) + " kg</b> total</div>" +
      (rows || '<div class="small mut">No boxes yet — fill the form and tap “Save Box &amp; Add Another”.</div>') +
      "</div>";
  }

  // "🚚 Courier" section of a completed flow's detail: shows the
  // recorded charge (amount · date · by) or, for the owner and the
  // flow's own store manager, an Add/Edit panel (amount + calendar
  // date defaulting to today). For the stock role the section is
  // not rendered at all — courier prices are hidden from stock.
  function courierSectionHtml(f) {
    // Stock never sees courier prices — the section is absent.
    if (!canSeeCourier()) return "";
    var amt = flowCourier(f);
    var editable = canCourier(f);
    var open = editable && state.courierPanel === f.id;
    var html = '<div class="card courier-card"><h3>🚚 Courier</h3>';
    if (amt > 0) {
      html += '<div class="kv"><span class="mut">Courier Paid</span><b>' + esc(fmtR(amt)) + "</b></div>" +
        '<div class="kv"><span class="mut">Date</span><b>' + esc(fmtDate(f.courierDate)) + "</b></div>" +
        '<div class="kv"><span class="mut">Recorded By</span><b title="' + esc(f.courierBy || "") + '">' +
        esc(emailShort(f.courierBy)) + "</b></div>";
    } else {
      html += '<p class="small mut" style="margin:2px 0 4px">Courier: — not recorded for this waybill yet.</p>';
    }
    if (editable && !open) {
      html += '<div class="btn-row"><button class="btn secondary small" id="crEdit">' +
        (amt > 0 ? "✏️ Edit Courier" : "＋ Add Courier") + "</button></div>";
    }
    if (open) {
      html += '<label class="flabel">Courier Amount (R)</label>' +
        '<input class="finput" id="crAmount" type="number" min="0" step="any" placeholder="e.g. 450" value="' +
        (amt > 0 ? esc(amt) : "") + '">' +
        '<label class="flabel">Date</label>' +
        '<input class="finput" id="crDate" type="date" value="' + esc(f.courierDate || todayStr()) + '">' +
        '<div id="crErr"></div>' +
        '<div class="btn-row"><button class="btn" id="crSave">Save Courier</button>' +
        '<button class="btn secondary" id="crCancel">Cancel</button></div>';
    }
    return html + "</div>";
  }

  // "🚀 Sent to Amazon" section of a completed flow's detail.
  // Dispatching is what moves the flow's box items into Amazon
  // stock (see amzReceived in data.js). Since v20 dispatching is
  // the OWNER's or the FLOW'S STORE MANAGER's job — the stock
  // person never sees this section (neither the button nor the
  // sent status card).
  function amzDispatchHtml(f) {
    if (isStock()) return "";
    if (f.amazonSentAt) {
      return '<div class="card"><h3>🚀 Amazon</h3>' +
        '<div class="kv"><span class="mut">Status</span><b>🚀 Sent to Amazon</b></div>' +
        '<div class="kv"><span class="mut">Date</span><b>' + esc(fmtDate(f.amazonSentAt)) + "</b></div>" +
        '<p class="small mut" style="margin:6px 0 0">The boxes in this waybill now count as stock at Amazon for their stores.</p></div>';
    }
    if (!canDispatch(f)) return "";
    var html = '<div class="card"><h3>🚀 Amazon</h3>' +
      '<p class="small mut" style="margin:2px 0 4px">Has this waybill gone to Amazon (FBA)? Mark it sent — its items then count as received at Amazon.</p>';
    if (state.amzDispatch === f.id) {
      html += '<label class="flabel">Sent Date</label>' +
        '<input class="finput" id="amzSentDate" type="date" value="' + todayStr() + '">' +
        '<div class="btn-row"><button class="btn" id="amzSentGo">🚀 Confirm — Sent to Amazon</button>' +
        '<button class="btn secondary" id="amzSentCancel">Cancel</button></div>';
    } else {
      html += '<div class="btn-row"><button class="btn secondary" id="amzSentBtn">🚀 Sent to Amazon</button></div>';
    }
    return html + "</div>";
  }

  function flowDetailView(f) {
    var boxes = flowBoxes(f.id);
    var st = flowStats(boxes);
    function cell(label, valueHtml) {
      return '<div class="pcell"><span class="plabel">' + label + '</span><span class="pval">' + valueHtml + "</span></div>";
    }
    var stores = st.storeIds.map(function (id) { return storeName(id); }).join(", ") || "—";
    var html = '<div class="view">' +
      '<button class="btn secondary small" id="flBack">← Back to Boxes</button>' +
      '<div class="card" style="margin-top:12px"><h3>🚚 ' + esc(flowLabel(f)) + "</h3>" +
      '<div class="pcard-meta"><span class="badge approved">Waybill</span>' +
      '<span class="badge grey">' + esc(fmtDate(f.date)) + "</span>" +
      (f.amazonSentAt ? '<span class="badge purple">🚀 Sent to Amazon · ' + esc(fmtDate(f.amazonSentAt)) + "</span>" : "") + "</div>" +
      '<div class="pgrid">' +
      cell("Stores", esc(stores)) +
      cell("Boxes", String(st.count)) +
      cell("Total Weight", esc(fmtKg(st.weight)) + " kg") +
      cell("Total Items", String(st.items)) +
      cell("Date", esc(fmtDate(f.date))) +
      "</div></div>" +
      '<div class="btn-row" style="margin:0 0 12px"><a class="btn wa" style="text-decoration:none;flex:1;text-align:center" target="_blank" rel="noopener" href="' + flowWaUrl(f) + '">📲 WhatsApp Share — Full Waybill</a></div>' +
      (canEditBox() ? '<div class="btn-row" style="margin:0 0 12px"><button class="btn secondary" id="flAddBox" style="flex:1">＋ Add Box to this Flow</button></div>' : "") +
      courierSectionHtml(f) +
      amzDispatchHtml(f) +
      '<div class="section-title">Boxes in this Flow</div>';
    if (!boxes.length) html += '<div class="empty"><span class="big">🧰</span>No boxes in this flow.</div>';
    html += boxes.map(function (b) { return boxCardHtml(b, true); }).join("");
    // Owner-only Delete Waybill (v21, two-tap confirm — same
    // pattern as the other deletes): removes the flow record AND
    // every box inside it in one action. Managers and the stock
    // role never see this. Derived figures (Amazon Received,
    // godown stock) unwind on their own because they are computed
    // from the boxes of dispatched flows.
    if (isOwner()) {
      html += '<div class="card" style="margin-top:12px"><h3>🗑 Delete Waybill</h3>' +
        '<p class="small mut" style="margin:2px 0 4px">Owner only — deletes this waybill and all ' +
        st.count + (st.count === 1 ? " box" : " boxes") + " inside it. This cannot be undone.</p>";
      if (state.flowDelConfirm === f.id) {
        html += '<div class="btn-row"><button class="btn red" data-flowdel2="' + f.id + '" type="button">⚠ Tap again to delete</button>' +
          '<button class="btn secondary" data-flowdelcancel="' + f.id + '" type="button">Cancel</button></div>';
      } else {
        html += '<div class="btn-row"><button class="btn red" data-flowdel="' + f.id + '" type="button">🗑 Delete Waybill</button></div>';
      }
      html += "</div>";
    }
    return html + "</div>";
  }

  // Detail view for loose boxes (v24) — boxes that belong to no
  // waybill, reached from the "📦 Loose Boxes (N)" card in the
  // flows area. Same box cards as inside a flow, per-box
  // WhatsApp Share and owner Delete included.
  function looseDetailView(boxes) {
    var html = '<div class="view">' +
      '<button class="btn secondary small" id="looseBack">← Back to Boxes</button>' +
      '<div class="section-title">📦 Loose Boxes (' + boxes.length + ")</div>";
    if (!boxes.length) html += '<div class="empty"><span class="big">🧰</span>No loose boxes.</div>';
    html += boxes.map(function (b) { return boxCardHtml(b, false); }).join("");
    return html + "</div>";
  }

  function makeFlow() {
    var dr = draftFlow();
    if (!dr) return;
    var boxes = flowBoxes(dr.id);
    if (!boxes.length) { toast("Add at least one box first"); return; }
    // The number was already reserved when the first box fixed
    // the flow's store — making the flow just stamps it done.
    D.update("flows", dr.id, { status: "done", date: todayStr() }).then(function () {
      state.flowJustMade = dr.id;
      state.flowOpenId = dr.id;
      toast(flowLabel(flowById(dr.id)) + " created ✔");
      render();
      window.scrollTo(0, 0);
    });
  }
  function discardDraft() {
    var dr = draftFlow();
    if (!dr) return;
    var boxes = flowBoxes(dr.id);
    var jobs = boxes.map(function (b) { return D.update("boxes", b.id, { flowId: null }); });
    Promise.all(jobs).then(function () { return D.remove("flows", dr.id); }).then(function () {
      toast("Draft discarded — boxes kept as loose boxes");
      render();
    });
  }
  // Owner-only (v21): delete a completed waybill AND all of its
  // boxes in one action — used to clear out test waybills the team
  // made while trying the app. Deleting the boxes is what unwinds
  // the derived figures: Amazon Received (boxes of dispatched
  // flows) and godown stock are computed from boxes, so they drop
  // on their own once the boxes are gone.
  function deleteFlow(fid) {
    var boxes = flowBoxes(fid);
    var jobs = boxes.map(function (b) { return D.remove("boxes", b.id); });
    Promise.all(jobs).then(function () { return D.remove("flows", fid); }).then(function () {
      if (state.flowJustMade === fid) state.flowJustMade = null;
      state.flowOpenId = null;
      state.courierPanel = null;
      state.amzDispatch = null;
      state.flowDelConfirm = null;
      toast("Waybill deleted ✔ — " + boxes.length + (boxes.length === 1 ? " box" : " boxes") + " removed with it");
      render();
      window.scrollTo(0, 0);
    });
  }

  /* ---------------- boxes ---------------- */
  function boxesView() {
    var d = db();
    if (state.flowOpenId) {
      var openFlow = flowById(state.flowOpenId);
      if (openFlow && openFlow.status === "done" && flowIsLive(openFlow) && canSeeFlow(openFlow)) return flowDetailView(openFlow);
      state.flowOpenId = null;
    }
    // Loose-boxes detail (v24), opened from the Loose Boxes card.
    // If the visible loose boxes are gone (e.g. the last one was
    // just deleted), fall back to the main Boxes view.
    if (state.looseOpen) {
      var lFilter = canFlow() ? state.boxStoreId : myStoreId();
      var lVis = looseBoxes().filter(function (b) { return lFilter === "ALL" || b.storeId === lFilter; });
      if (lVis.length) return looseDetailView(lVis);
      state.looseOpen = false;
    }
    var dr = draftFlow();
    var building = !!(dr && canFlow());
    // Owner & stock browse every store; a manager is locked to
    // their own store — chips, box list and flows all follow this.
    var filter = canFlow() ? state.boxStoreId : myStoreId();
    var chips = canFlow()
      ? ["ALL"].concat(d.stores.map(function (s) { return s.id; }))
      : [myStoreId()];
    var chipHtml = chips.map(function (id) {
      var count = id === "ALL" ? d.boxes.length : d.boxes.filter(function (b) { return b.storeId === id; }).length;
      var label = id === "ALL" ? "All" : storeName(id);
      return '<button type="button" class="spick-btn' + (filter === id ? " on" : "") + '" data-boxfilter="' + id + '">' +
        esc(label) + ' <span class="spick-count">(' + count + ")</span></button>";
    }).join("");
    if (!state.boxItems.length) state.boxItems = [{ name: "", qty: "" }];
    var bf = state.boxForm || {};
    var bfDate = state.boxFormDay === todayStr() && bf.date ? bf.date : todayStr();
    var boxItemsHtml = state.boxItems.map(function (it, i) {
      return '<div class="item-line box-line">' +
        lineMediaHtml("box", i, it.name) +
        '<div class="combo"><input class="finput bx-name combo-input" data-i="' + i + '" placeholder="Item name" autocomplete="off" value="' + esc(it.name) + '">' +
        suggestListHtml("bxList" + i) + "</div>" +
        '<input class="finput bx-qty" data-i="' + i + '" type="number" min="0" step="any" placeholder="Qty" value="' + esc(it.qty) + '">' +
        '<button class="icon-btn bx-del" data-i="' + i + '" type="button" title="Remove item">×</button></div>';
    }).join("");

    // The Pack a Box form IS the waybill builder (v20): there is
    // no separate "New Flow" step — saving the first box with
    // "Save Box & Add Another" starts the current waybill on its
    // own, the added boxes collect in the panel below, and one
    // "✓ Make Flow" button finishes it (1 box or 10, same way).
    // "Save as Loose Box" stays as the small secondary option.
    // The form is owner + stock only. A manager opening Boxes
    // sees the flows list, no form.
    var pickNames = itemNames(state.bxStore || (d.stores[0] && d.stores[0].id));
    var pickHtml = pickNames.length
      ? '<div class="item-pick">' + pickNames.map(function (n) {
          return '<button type="button" class="item-chip" data-boxpick="' + esc(n) + '">' +
            itemThumbHtml(n) + "<span>" + esc(n) + "</span></button>";
        }).join("") + "</div>"
      : '<p class="small mut" style="margin:2px 2px 0">No saved items yet — type the item name above.</p>';
    // Form modes (v24): normal waybill builder, Edit Box (in
    // place, pre-filled), or Add Box bound to a completed flow.
    var editBox = state.editBoxId ? boxById(state.editBoxId) : null;
    if (state.editBoxId && !editBox) state.editBoxId = null;
    var addFlow = state.addToFlowId ? flowById(state.addToFlowId) : null;
    if (state.addToFlowId && !addFlow) state.addToFlowId = null;
    var formMode = editBox ? "edit" : (addFlow ? "add" : "normal");
    var html = '<div class="view">';
    if (canFlow()) {
    var formTitle = formMode === "edit" ? "✏️ Edit Box"
      : formMode === "add" ? "＋ Add Box — " + esc(flowLabel(addFlow))
      : "🧰 Pack a Box" + (building ? " — Waybill" : "");
    var formNote = formMode === "edit"
      ? '<p class="small mut" style="margin:2px 0 4px">Editing Box ' + boxDisplayNo(editBox) + " — Save Changes updates it in place (same flow, same position).</p>"
      : formMode === "add"
      ? '<p class="small mut" style="margin:2px 0 4px">This box joins <b>' + esc(flowLabel(addFlow)) + "</b> directly.</p>"
      : (building ? draftPanelHtml(dr)
                : '<p class="small mut" style="margin:2px 0 4px">Boxes saved with “Save Box &amp; Add Another” collect into one waybill — tap ✓ Make Flow when done. Ek box ka bhi flow banta hai, 10 ka bhi.</p>');
    var formStores = formMode === "add"
      ? storePickHtml("bxStore", [storeById(flowStoreId(addFlow))], flowStoreId(addFlow))
      : storePickHtml("bxStore", d.stores, state.bxStore || d.stores[0].id);
    html += '<div class="card" id="bxFormCard"><h3>' + formTitle + "</h3>" +
      formNote +
      '<label class="flabel">Store</label>' + formStores +
      '<label class="flabel">Box No</label><input class="finput" id="bxNo" placeholder="e.g. B14" value="' + esc(bf.boxNo || "") + '">' +
      '<label class="flabel">Weight (KG)</label><input class="finput" id="bxWeight" type="number" min="0" step="0.1" placeholder="e.g. 12.5" value="' + esc(bf.weight || "") + '">' +
      '<label class="flabel">Dimensions (cm) — L × W × H</label>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">' +
      '<input class="finput" id="bxL" type="number" min="0" placeholder="Length" value="' + esc(bf.length || "") + '">' +
      '<input class="finput" id="bxW" type="number" min="0" placeholder="Width" value="' + esc(bf.width || "") + '">' +
      '<input class="finput" id="bxH" type="number" min="0" placeholder="Height" value="' + esc(bf.height || "") + '"></div>' +
      '<label class="flabel">Items Inside</label>' +
      '<div class="line-head box-head" aria-hidden="true"><span></span><span>Item</span><span>Qty</span><span></span></div>' + boxItemsHtml +
      '<input type="file" id="bxImgCam" accept="image/*" capture="environment" style="display:none">' +
      '<button class="btn secondary small" id="bxAddItem" type="button">+ Add Item</button>' +
      '<div class="sk-sub">📦 All Items — tap to add</div>' + pickHtml +
      '<label class="flabel">Date</label><input class="finput" id="bxDate" type="date" value="' + bfDate + '">' +
      '<div id="bxWarn"></div>' +
      (formMode === "edit"
        ? '<div class="btn-row"><button class="btn" id="bxEditSave">💾 Save Changes</button><button class="btn secondary" id="bxModeCancel">Cancel</button></div></div>'
        : formMode === "add"
        ? '<div class="btn-row"><button class="btn" id="bxAddToFlowSave">💾 Save Box to Flow</button><button class="btn secondary" id="bxModeCancel">Cancel</button></div></div>'
        : '<div class="btn-row"><button class="btn" id="bxAddAnother">Save Box &amp; Add Another</button></div>');
    if (formMode === "normal" && building) {
      var dst = flowStats(flowBoxes(dr.id));
      html += '<div class="btn-row"><button class="btn green" id="bxMakeFlow"' + (dst.count ? "" : " disabled") + ">✓ Make Flow</button>" +
        '<button class="btn secondary" id="bxDiscardDraft">Discard Waybill</button></div>';
    }
    if (formMode === "normal") {
      html += '<div class="btn-row"><button class="btn secondary" id="bxSave">Save as Loose Box</button></div></div>';
    }
    } // end of the owner/stock-only Pack a Box form

    /* ----- Flows / Waybills section ----- */
    html += '<div class="section-title">🚚 Flows / Waybills</div>' +
      '<div class="store-pick" style="margin-bottom:12px">' + chipHtml + "</div>";
    // Completed flows visible to this user, following the store
    // filter chips above (a manager only ever sees their store).
    // Zero-box completed flows are excluded (flowIsLive), which
    // also keeps them out of the totals strip computed below.
    var done = flowsArr().filter(function (f) { return f.status === "done" && flowIsLive(f) && canSeeFlow(f); })
      .filter(function (f) {
        if (filter === "ALL") return true;
        if (flowStoreId(f) === filter) return true;
        return flowBoxes(f.id).some(function (b) { return b.storeId === filter; });
      })
      .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    if (done.length) {
      var tBoxes = 0, tWeight = 0, tCourier = 0;
      done.forEach(function (f) {
        var fst = flowStats(flowBoxes(f.id));
        tBoxes += fst.count; tWeight += fst.weight; tCourier += flowCourier(f);
      });
      html += '<div class="flow-totals">' +
        '<div><span class="ft-lab">Waybills</span><span class="ft-val">' + done.length + "</span></div>" +
        '<div><span class="ft-lab">Boxes</span><span class="ft-val">' + tBoxes + "</span></div>" +
        '<div><span class="ft-lab">Total Weight</span><span class="ft-val">' + esc(fmtKg(tWeight)) + " kg</span></div>" +
        (canSeeCourier() ? '<div><span class="ft-lab">Total Courier</span><span class="ft-val">' + esc(fmtR(tCourier)) + "</span></div>" : "") + "</div>";
    }
    if (!done.length) html += '<div class="empty"><span class="big">🚚</span>No flows yet.</div>';
    html += done.map(flowCardHtml).join("");

    // Loose boxes (v24): boxes that belong to no waybill get ONE
    // card here in the flows area — there is no separate Packed
    // Boxes list anymore (owner's order): boxes are seen inside
    // their flow, and loose ones inside this card's detail view.
    var looseVis = looseBoxes().filter(function (b) { return filter === "ALL" || b.storeId === filter; });
    if (looseVis.length) {
      html += '<div class="list-row flow-card" data-looseopen="1">' +
        '<div class="lr-top"><span class="lr-title">📦 Loose Boxes (' + looseVis.length + ")</span></div>" +
        '<div class="lr-sub">Boxes not in any waybill</div>' +
        '<div class="small mut" style="margin-top:6px">Tap to see the boxes inside →</div></div>';
    }
    return html + "</div>";
  }
  function readBoxItems() {
    state.boxItems = state.boxItems.map(function (it, i) {
      var n = document.querySelector('.bx-name[data-i="' + i + '"]');
      var q = document.querySelector('.bx-qty[data-i="' + i + '"]');
      return { name: n ? n.value : it.name, qty: q ? q.value : it.qty };
    });
    if (!state.boxItems.length) state.boxItems = [{ name: "", qty: "" }];
    return state.boxItems;
  }
  function readBoxForm() {
    if (!$("#bxNo")) return state.boxForm;
    state.boxForm = {
      boxNo: $("#bxNo").value, weight: $("#bxWeight").value,
      length: $("#bxL").value, width: $("#bxW").value, height: $("#bxH").value,
      date: $("#bxDate").value
    };
    state.boxFormDay = todayStr();
    readBoxItems();
    return state.boxForm;
  }
  function doAddBox(rec) {
    return D.add("boxes", rec).then(function () {
      if (rec.flowId) {
        var f = flowById(rec.flowId);
        // First box in a draft fixes the flow's store and reserves
        // that store's next flow number (1001, 1002, …).
        if (f && !f.storeId) {
          return D.update("flows", f.id, { storeId: rec.storeId, seq: nextFlowSeq(rec.storeId, f.id) });
        }
      }
    }).then(function () {
      // Box item names deliberately do NOT join the catalogue
      // (v20: catalogue is explicit — Items Files + Settings only).
      state.boxWarn = null; state.bxDraft = null;
      state.boxItems = [{ name: "", qty: "" }];
      state.boxForm = null; state.boxFormDay = null;
      if (rec.flowId) {
        state.bxStore = rec.storeId; // next box starts on the store just used
        var fDone = flowById(rec.flowId);
        if (state.addToFlowId === rec.flowId && fDone && fDone.status === "done") {
          // Added to an existing completed flow (v24): go back
          // into that flow's detail.
          state.addToFlowId = null;
          state.flowOpenId = rec.flowId;
          toast("Box added to " + flowLabel(fDone) + " ✔");
        } else {
          toast("Box added to flow ✔ (" + flowBoxes(rec.flowId).length + " in draft)");
        }
      } else {
        toast("Box packed ✔");
      }
      render();
    });
  }
  // Direct box edit (v24, owner's order): the Pack a Box form
  // opens pre-filled with the box's data; saving updates the
  // SAME record in place — same flow membership, same createdAt,
  // so the box keeps its position (and per-flow number). No
  // approval request and no stock-warning interstitial: the
  // derived figures (godown stock, Amazon Received) simply
  // follow the new quantities, and any negative stock surfaces
  // in the owner/manager Home Reminders as usual.
  function startBoxEdit(id) {
    var b = boxById(id);
    if (!b) return;
    state.editBoxId = id; state.addToFlowId = null;
    state.bxStore = b.storeId;
    state.boxForm = { boxNo: b.boxNo || "", weight: b.weightKg || "", length: b.length || "", width: b.width || "", height: b.height || "", date: b.date || todayStr() };
    state.boxFormDay = todayStr();
    var items = D.parseBoxItems(b.items);
    state.boxItems = items.length ? items.map(function (it) { return { name: it.name, qty: String(it.qty) }; }) : [{ name: "", qty: "" }];
    state.boxWarn = null; state.bxDraft = null;
    state.flowOpenId = null; state.looseOpen = false;
    render(); window.scrollTo(0, 0);
  }
  function saveBoxEdit() {
    var b = state.editBoxId ? boxById(state.editBoxId) : null;
    if (!b) { cancelBoxFormMode(); return; }
    readBoxForm();
    var itemLines = state.boxItems.map(function (it) {
      var name = cleanName(it.name);
      var qty = parseFloat(it.qty);
      if (!isFinite(qty) || qty <= 0) qty = name ? 1 : 0;
      return { name: name, qty: qty };
    }).filter(function (it) { return it.name && it.qty > 0; });
    if (!itemLines.length) { $("#bxWarn").innerHTML = '<div class="err">Add at least one item inside the box.</div>'; return; }
    var patch = {
      date: $("#bxDate").value || b.date,
      boxNo: $("#bxNo").value.trim(),
      storeId: pickVal("bxStore") || b.storeId,
      weightKg: parseFloat($("#bxWeight").value) || 0,
      length: parseFloat($("#bxL").value) || 0,
      width: parseFloat($("#bxW").value) || 0,
      height: parseFloat($("#bxH").value) || 0,
      items: itemLines,
      itemsText: itemLines.map(function (it) { return it.name + " x " + formatQty(it.qty); }).join("\n")
    };
    D.update("boxes", b.id, patch).then(function () {
      toast("Box updated ✔");
      exitBoxFormMode(b);
    });
  }
  // "＋ Add Box" on a completed flow (v24): the Pack a Box form
  // opens bound to that flow and its store; saving runs through
  // saveBoxFromForm with the flow's id, so the 10-box waybill
  // limit and the usual guards apply to additions too.
  function startAddToFlow(flowId) {
    var f = flowById(flowId);
    if (!f) return;
    state.addToFlowId = flowId; state.editBoxId = null;
    state.bxStore = flowStoreId(f);
    state.boxForm = null; state.boxFormDay = null;
    state.boxItems = [{ name: "", qty: "" }];
    state.boxWarn = null; state.bxDraft = null;
    state.flowOpenId = null; state.looseOpen = false;
    render(); window.scrollTo(0, 0);
  }
  // Leave an edit/add form mode and return to where it was
  // entered from (the box's flow detail, the loose detail, or
  // the completed flow for Add Box).
  function exitBoxFormMode(boxRec) {
    state.editBoxId = null; state.addToFlowId = null;
    state.boxItems = [{ name: "", qty: "" }];
    state.boxForm = null; state.boxFormDay = null;
    state.boxWarn = null; state.bxDraft = null;
    if (boxRec && boxRec.flowId) { state.flowOpenId = boxRec.flowId; state.looseOpen = false; }
    else if (boxRec) { state.looseOpen = true; state.flowOpenId = null; }
    render(); window.scrollTo(0, 0);
  }
  function cancelBoxFormMode() {
    var b = state.editBoxId ? boxById(state.editBoxId) : null;
    var f = state.addToFlowId ? flowById(state.addToFlowId) : null;
    state.editBoxId = null; state.addToFlowId = null;
    state.boxItems = [{ name: "", qty: "" }];
    state.boxForm = null; state.boxFormDay = null;
    state.boxWarn = null; state.bxDraft = null;
    if (b && b.flowId) state.flowOpenId = b.flowId;
    else if (b) state.looseOpen = true;
    else if (f) state.flowOpenId = f.id;
    render(); window.scrollTo(0, 0);
  }
  // "Save Box & Add Another": the box joins the current waybill.
  // There is NO separate "start flow" step (v20) — when no draft
  // exists yet, saving the first box creates the waybill draft
  // automatically; the box form's own fields are read afterwards
  // by saveBoxFromForm, so nothing typed is lost.
  function saveBoxToWaybill() {
    var dr = draftFlow();
    if (dr) { saveBoxFromForm(dr.id); return; }
    D.add("flows", { status: "draft", storeId: null, seq: null, createdBy: state.user.email, date: todayStr(), courierAmount: 0, courierDate: "", courierBy: "" })
      .then(function (f) { saveBoxFromForm(f.id); });
  }
  // Reads the Pack a Box form and saves. flowId = draft id when the
  // box joins the current flow, null for a loose box. Keeps the
  // existing negative-stock warning (Pack Anyway / Go Back).
  function saveBoxFromForm(flowId) {
    // Waybill limit (v24, owner's rule): a flow holds at most
    // 10 boxes. The 11th box is refused — the waybill must be
    // made (✓ Make Flow) before more boxes can join a new one.
    if (flowId && flowBoxes(flowId).length >= 10) {
      var fullMsg = "Waybill full — 10 boxes ho gaye, pehle ✓ Make Flow karein";
      toast(fullMsg);
      var wEl = $("#bxWarn");
      if (wEl) wEl.innerHTML = '<div class="err">' + fullMsg + "</div>";
      return;
    }
    readBoxForm();
    var itemLines = state.boxItems.map(function (it) {
      var name = cleanName(it.name);
      var qty = parseFloat(it.qty);
      if (!isFinite(qty) || qty <= 0) qty = name ? 1 : 0;
      return { name: name, qty: qty };
    }).filter(function (it) { return it.name && it.qty > 0; });
    var rec = {
      date: $("#bxDate").value || todayStr(),
      boxNo: $("#bxNo").value.trim(),
      storeId: pickVal("bxStore"),
      weightKg: parseFloat($("#bxWeight").value) || 0,
      length: parseFloat($("#bxL").value) || 0,
      width: parseFloat($("#bxW").value) || 0,
      height: parseFloat($("#bxH").value) || 0,
      items: itemLines,
      itemsText: itemLines.map(function (it) { return it.name + " x " + formatQty(it.qty); }).join("\n"),
      packedBy: state.user.email,
      flowId: flowId || null
    };
    if (!rec.items.length) { $("#bxWarn").innerHTML = '<div class="err">Add at least one item inside the box.</div>'; return; }
    // Negative-stock guard: check what this box does to stock levels.
    var stock = D.computeStock(db(), rec.storeId);
    var leftMap = {};
    stock.forEach(function (r) { leftMap[r.name] = r.left; });
    var warnings = [];
    D.parseBoxItems(rec.items).forEach(function (it) {
      var after = (leftMap[it.name] || 0) - it.qty;
      if (after < 0) warnings.push(it.name + " will go to " + after + " (only " + (leftMap[it.name] || 0) + " in stock)");
    });
    // Owner's rule (2026-12-08): reminders and stock warnings go
    // to the owner and the managers — NEVER to the stock role.
    // So for Bula the guard never interrupts: his box just packs,
    // and any negative stock surfaces in the owner's and that
    // store manager's Home Reminders instead.
    if (warnings.length && !state.boxWarn && !isStock()) {
      state.boxWarn = warnings;
      state.bxDraft = rec;
      $("#bxWarn").innerHTML = '<div class="warn">⚠️ <b>Low stock warning:</b><br>' +
        warnings.map(esc).join("<br>") +
        '<br>Pack anyway?<div class="btn-row"><button class="btn red small" id="bxForce">Pack Anyway</button>' +
        '<button class="btn secondary small" id="bxCancelWarn">Go Back</button></div></div>';
      $("#bxForce").addEventListener("click", function () { doAddBox(state.bxDraft); });
      $("#bxCancelWarn").addEventListener("click", function () { state.boxWarn = null; render(); });
      return;
    }
    doAddBox(rec);
  }
  function bindBoxes() {
    if (state.flowOpenId) {
      var back = $("#flBack");
      if (back) back.addEventListener("click", function () {
        state.flowOpenId = null; state.courierPanel = null; state.amzDispatch = null; state.flowDelConfirm = null; render(); window.scrollTo(0, 0);
      });
      var crEdit = $("#crEdit");
      if (crEdit) crEdit.addEventListener("click", function () {
        state.courierPanel = state.flowOpenId; render();
      });
      var crCancel = $("#crCancel");
      if (crCancel) crCancel.addEventListener("click", function () {
        state.courierPanel = null; render();
      });
      var crSave = $("#crSave");
      if (crSave) crSave.addEventListener("click", function () {
        var amt = parseFloat($("#crAmount").value);
        if (!isFinite(amt) || amt <= 0) {
          $("#crErr").innerHTML = '<div class="err">Enter the courier amount.</div>';
          return;
        }
        var patch = {
          courierAmount: amt,
          courierDate: $("#crDate").value || todayStr(),
          courierBy: state.user.email
        };
        D.update("flows", state.flowOpenId, patch).then(function () {
          state.courierPanel = null;
          toast("Courier saved ✔ — " + fmtR(amt));
          render();
        });
      });
      var amzBtn = $("#amzSentBtn");
      if (amzBtn) amzBtn.addEventListener("click", function () {
        state.amzDispatch = state.flowOpenId; render();
      });
      var amzCancel = $("#amzSentCancel");
      if (amzCancel) amzCancel.addEventListener("click", function () {
        state.amzDispatch = null; render();
      });
      var amzGo = $("#amzSentGo");
      if (amzGo) amzGo.addEventListener("click", function () {
        var fid = state.flowOpenId;
        var date = ($("#amzSentDate") && $("#amzSentDate").value) || todayStr();
        D.update("flows", fid, { amazonSentAt: date }).then(function () {
          state.amzDispatch = null;
          toast("🚀 Waybill marked sent to Amazon ✔");
          render();
        });
      });
      // Delete Waybill (owner only, two-tap confirm).
      document.querySelectorAll("[data-flowdel]").forEach(function (b) {
        b.addEventListener("click", function () {
          state.flowDelConfirm = b.getAttribute("data-flowdel"); render();
        });
      });
      document.querySelectorAll("[data-flowdelcancel]").forEach(function (b) {
        b.addEventListener("click", function () { state.flowDelConfirm = null; render(); });
      });
      document.querySelectorAll("[data-flowdel2]").forEach(function (b) {
        b.addEventListener("click", function () { deleteFlow(b.getAttribute("data-flowdel2")); });
      });
      // Per-box Delete inside the flow detail (owner only — the
      // button only renders for the owner).
      document.querySelectorAll("[data-boxdel]").forEach(function (b) {
        b.addEventListener("click", function () {
          D.remove("boxes", b.getAttribute("data-boxdel")).then(function () { toast("Box deleted"); render(); });
        });
      });
      // Direct box/flow editing (v24): ＋ Add Box, per-box Edit
      // and Remove-from-Flow (owner + stock only — the controls
      // only render for them).
      var flAdd = $("#flAddBox");
      if (flAdd) flAdd.addEventListener("click", function () { startAddToFlow(state.flowOpenId); });
      document.querySelectorAll("[data-boxedit]").forEach(function (b) {
        b.addEventListener("click", function () { startBoxEdit(b.getAttribute("data-boxedit")); });
      });
      document.querySelectorAll("[data-boxremoveflow]").forEach(function (b) {
        b.addEventListener("click", function () {
          D.update("boxes", b.getAttribute("data-boxremoveflow"), { flowId: null }).then(function () {
            toast("Box removed from flow — it is now a loose box");
            render();
          });
        });
      });
      return;
    }
    if (state.looseOpen) {
      var looseBackBtn = $("#looseBack");
      if (looseBackBtn) looseBackBtn.addEventListener("click", function () {
        state.looseOpen = false; render(); window.scrollTo(0, 0);
      });
      document.querySelectorAll("[data-boxdel]").forEach(function (b) {
        b.addEventListener("click", function () {
          D.remove("boxes", b.getAttribute("data-boxdel")).then(function () { toast("Box deleted"); render(); });
        });
      });
      document.querySelectorAll("[data-boxedit]").forEach(function (b) {
        b.addEventListener("click", function () { startBoxEdit(b.getAttribute("data-boxedit")); });
      });
      return;
    }
    document.querySelectorAll("[data-boxfilter]").forEach(function (b) {
      b.addEventListener("click", function () { state.boxStoreId = b.getAttribute("data-boxfilter"); render(); });
    });
    document.querySelectorAll("[data-boxdel]").forEach(function (b) {
      b.addEventListener("click", function () {
        D.remove("boxes", b.getAttribute("data-boxdel")).then(function () { toast("Box deleted"); render(); });
      });
    });
    document.querySelectorAll("[data-flowopen]").forEach(function (c) {
      c.addEventListener("click", function () {
        state.editBoxId = null; state.addToFlowId = null;
        state.flowOpenId = c.getAttribute("data-flowopen"); render(); window.scrollTo(0, 0);
      });
    });
    document.querySelectorAll("[data-looseopen]").forEach(function (c) {
      c.addEventListener("click", function () {
        state.editBoxId = null; state.addToFlowId = null;
        state.looseOpen = true; render(); window.scrollTo(0, 0);
      });
    });
    // Pack a Box form modes (v24): Edit Box / Add Box to Flow.
    var bxEditSave = $("#bxEditSave");
    if (bxEditSave) bxEditSave.addEventListener("click", saveBoxEdit);
    var bxAddFlowSave = $("#bxAddToFlowSave");
    if (bxAddFlowSave) bxAddFlowSave.addEventListener("click", function () { saveBoxFromForm(state.addToFlowId); });
    var bxModeCancel = $("#bxModeCancel");
    if (bxModeCancel) bxModeCancel.addEventListener("click", cancelBoxFormMode);
    document.querySelectorAll("[data-draftdel]").forEach(function (b) {
      b.addEventListener("click", function () {
        readBoxForm();
        D.update("boxes", b.getAttribute("data-draftdel"), { flowId: null }).then(function () {
          toast("Box removed from draft"); render();
        });
      });
    });
    document.querySelectorAll(".bx-name").forEach(function (inp) {
      inp.addEventListener("input", function () {
        readBoxItems();
        refreshLineMedia("box", +inp.getAttribute("data-i"));
      });
      bindAutocomplete(inp, document.getElementById("bxList" + inp.getAttribute("data-i")), function () {
        return itemNames(pickVal("bxStore") || state.bxStore || null);
      }, function () {
        readBoxItems();
        refreshLineMedia("box", +inp.getAttribute("data-i"));
      });
    });
    var bxImg = $("#bxImgCam");
    if (bxImg) bxImg.addEventListener("change", function () {
      handleItemImageFile("box", bxImg.files && bxImg.files[0]);
      bxImg.value = "";
    });
    document.querySelectorAll(".bx-del").forEach(function (b) {
      b.addEventListener("click", function () {
        readBoxForm();
        state.boxItems.splice(+b.getAttribute("data-i"), 1);
        if (!state.boxItems.length) state.boxItems = [{ name: "", qty: "" }];
        render();
      });
    });
    var bxAdd = $("#bxAddItem");
    if (bxAdd) bxAdd.addEventListener("click", function () {
      readBoxForm(); state.boxItems.push({ name: "", qty: "" }); render();
    });
    bindStorePicker("bxStore", function (v) {
      readBoxForm(); state.bxStore = v; state.boxWarn = null;
      render(); // the All Items tap list follows the chosen store
    });
    document.querySelectorAll("[data-boxpick]").forEach(function (b) {
      b.addEventListener("click", function () {
        var name = b.getAttribute("data-boxpick");
        readBoxForm();
        var found = false;
        state.boxItems = state.boxItems.map(function (it) {
          if (!found && cleanName(it.name).toLowerCase() === name.toLowerCase()) {
            found = true;
            return { name: it.name, qty: String((parseFloat(it.qty) || 0) + 1) };
          }
          return it;
        });
        if (!found) {
          var emptyIx = -1;
          state.boxItems.forEach(function (it, i) { if (emptyIx < 0 && !cleanName(it.name)) emptyIx = i; });
          if (emptyIx >= 0) state.boxItems[emptyIx] = { name: name, qty: "1" };
          else state.boxItems.push({ name: name, qty: "1" });
        }
        render();
      });
    });
    var bxSaveBtn = $("#bxSave");
    if (bxSaveBtn) bxSaveBtn.addEventListener("click", function () { saveBoxFromForm(null); });
    var addAnother = $("#bxAddAnother");
    if (addAnother) addAnother.addEventListener("click", saveBoxToWaybill);
    var mk = $("#bxMakeFlow");
    if (mk) mk.addEventListener("click", makeFlow);
    var bxDiscard = $("#bxDiscardDraft");
    if (bxDiscard) bxDiscard.addEventListener("click", discardDraft);
  }

  /* ---------------- stock / inventory ----------------
     Per store, per item — the owner's simple model (v20):
     RECEIVED = total qty purchased for the store (cumulative,
     purana + naya add hota rehta hai), SOLD = total qty that
     went out in boxes belonging to COMPLETED flows (waybills),
     LEFT = Received − Sold. The RATE is the weighted average of
     purchase rates, so Stock Value = Left × avg rate. Hand-
     recorded sales (sales collection) no longer move these
     headline numbers — they stay visible in the item's detail
     history only. A date-range filter narrows the Received and
     Sold columns to movements inside the range, and every item
     expands to its purchases (date · qty · buy rate · line
     total) plus its flow-out entries (flow no · date · qty). */
  function stockDetail(storeId) {
    var d = db();
    var doneFlows = {};
    (d.flows || []).forEach(function (f) { if (f.status === "done") doneFlows[f.id] = f; });
    var map = {};
    function row(name) {
      if (!map[name]) map[name] = { name: name, inQty: 0, inAmount: 0, packedQty: 0, flowQty: 0, soldQty: 0, movements: [], sales: [] };
      return map[name];
    }
    d.purchases.forEach(function (p) {
      if (p.forStoreId !== storeId) return;
      (p.items || []).forEach(function (it) {
        var qty = +it.qty || 0, rate = purchaseItemRate(it);
        var amt = (it.amount != null && it.amount !== "") ? (+it.amount || 0) : qty * rate;
        var r = row(it.name);
        r.inQty += qty; r.inAmount += amt;
        r.movements.push({ date: p.date || "", kind: "in", qty: qty, rate: rate, amount: amt,
          note: (p.supplier || "") + (p.billNo ? " · " + p.billNo : ""), ts: p.createdAt || "" });
      });
    });
    d.boxes.forEach(function (b) {
      if (b.storeId !== storeId) return;
      var fl = b.flowId ? doneFlows[b.flowId] : null;
      D.parseBoxItems(b.items).forEach(function (it) {
        var r = row(it.name);
        r.packedQty += +it.qty || 0;
        if (fl) {
          r.flowQty += +it.qty || 0;
          r.movements.push({ date: fl.date || b.date || "", kind: "flow", qty: +it.qty || 0,
            note: flowLabel(fl), ts: fl.createdAt || b.createdAt || "" });
        }
      });
    });
    (d.sales || []).forEach(function (s) {
      if (s.storeId !== storeId) return;
      var r = row(s.itemName);
      r.soldQty += +s.qty || 0;
      r.sales.push(s);
    });
    return Object.keys(map).sort().map(function (k) {
      var r = map[k];
      r.avgRate = r.inQty ? r.inAmount / r.inQty : 0;
      r.left = r.inQty - r.flowQty;
      r.stockValue = r.left * r.avgRate;
      r.sales.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || String(b.createdAt || "").localeCompare(String(a.createdAt || "")); });
      r.movements.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || String(b.ts).localeCompare(String(a.ts)); });
      return r;
    });
  }
  function stockRange() {
    var to = state.stockTo || todayStr();
    return { from: state.stockFrom || "", to: to,
      active: !!state.stockFrom || (!!state.stockTo && state.stockTo !== todayStr()) };
  }
  function inStockRange(dateStr, rg) {
    var dt = String(dateStr || "").slice(0, 10);
    return (!rg.from || dt >= rg.from) && dt <= rg.to;
  }
  function canRecordSale(storeId) {
    return isOwner() || isStock() || myStoreId() === storeId;
  }
  function saleHistoryHtml(r, sid) {
    if (!r.sales.length) return '<p class="small mut" style="margin:4px 0 0">No sales recorded yet.</p>';
    return r.sales.map(function (s) {
      var btn = "";
      if (isOwner()) {
        btn = state.saleDelConfirm === s.id
          ? '<button class="btn red small" data-saledel2="' + s.id + '" type="button">⚠ Tap again to delete</button>'
          : '<button class="btn secondary small" data-saledel="' + s.id + '" type="button">Delete</button>';
      } else {
        btn = '<button class="btn secondary small" data-salereqdel="' + s.id + '" type="button">Request Delete</button>';
      }
      return '<div class="mv-row"><span>🛒 Sold × ' + esc(formatQty(s.qty)) + " · " + esc(fmtDate(s.date)) +
        '</span><span class="mv-note">by ' + esc(emailShort(s.by)) + "</span>" + btn + "</div>";
    }).join("");
  }
  function stockDetailRowHtml(r, sid, rg) {
    var mv = r.movements.map(function (m) {
      var label, right = "";
      if (m.kind === "in") {
        label = "⬇ In × " + formatQty(m.qty) + " @ " + fmtR(m.rate);
        right = fmtR(m.amount);
      } else if (m.kind === "flow") {
        label = "🚚 Out × " + formatQty(m.qty);
      } else {
        label = "🛒 Sold × " + formatQty(m.qty);
        right = "by " + esc(emailShort(m.by));
      }
      return '<div class="mv-row"><span>' + label + " · " + esc(fmtDate(m.date)) + '</span>' +
        '<span class="mv-note">' + esc(m.note || "") + right + "</span></div>";
    }).join("");
    var html = '<div class="sk-detail">' +
      '<div class="sk-sub">📅 Date-wise movements</div>' + (mv || '<p class="small mut">No movements yet.</p>') +
      '<div class="sk-sub">🛒 Sales history</div>' + saleHistoryHtml(r, sid);
    if (canRecordSale(sid)) {
      if (state.saleWarn && state.saleWarn.name === r.name && state.saleWarn.storeId === sid) {
        var sw = state.saleWarn;
        html += '<div class="warn" style="margin-top:10px">⚠️ <b>Low stock warning:</b><br>' +
          esc(r.name) + " will go to " + (sw.left - sw.qty) + " (only " + sw.left + " left in stock)." +
          '<br>Record anyway?<div class="btn-row"><button class="btn red small" id="saleForce" type="button">Record Anyway</button>' +
          '<button class="btn secondary small" id="saleWarnCancel" type="button">Go Back</button></div></div>';
      } else if (state.salePanel === r.name) {
        html += '<div class="sk-sub">🛒 Record a sale</div>' +
          '<div class="sale-form"><input class="finput" id="saleQty" type="number" min="0" step="any" placeholder="Qty sold">' +
          '<input class="finput" id="saleDate" type="date" value="' + todayStr() + '">' +
          '<button class="btn green small" id="saleSave" type="button">Save Sale</button>' +
          '<button class="btn secondary small" id="saleCancel" type="button">Cancel</button></div>' +
          '<div id="saleErr"></div>';
      } else {
        html += '<div class="btn-row" style="margin-top:10px"><button class="btn green small" data-saleopen="' + esc(r.name) + '" type="button">🛒 Record Sale</button></div>';
      }
    }
    return html + "</div>";
  }
  function stockAmzHtml(sid) {
    var rows = amzStockDetail(sid);
    var withStock = rows.filter(function (r) { return r.received > 0 || r.sold > 0 || r.left !== 0; });
    var html = '<div class="card"><h3>🛒 Amazon Stock — ' + esc(storeName(sid)) + "</h3>" +
      '<p class="small mut">Waybills marked “🚀 Sent to Amazon” land here. Left = Received − Sold. ' +
      'Import the Seller Central report (📥 button above) or record Amazon sales by hand — dono ka hisaab yahin milta hai.</p>';
    if (!withStock.length) {
      return html + '<div class="empty"><span class="big">🛒</span>No stock at Amazon yet.<br>Open a waybill in Boxes and tap “🚀 Sent to Amazon”.</div></div>';
    }
    var totReceived = 0, totLeft = 0;
    var body = withStock.map(function (r) {
      totReceived += r.received; totLeft += r.left;
      var thumb = itemThumbHtml(r.name);
      var open = state.amzOpen === r.name;
      var days = r.daysLeft == null ? "—" : (r.left <= 0 ? "0 — khatam" : "≈ " + Math.floor(r.daysLeft));
      var out = "<tr><td>" + (thumb ? '<span class="stock-item">' + thumb + "<span>" + esc(r.name) + "</span></span>" : esc(r.name)) +
        '<div class="cell-sub">' + (r.sku ? "SKU " + esc(r.sku) + " · " : "") +
        '<button class="link-btn" data-amzopen="' + esc(r.name) + '" type="button">' + (open ? "▲ Hide" : "📅 Detail") + "</button>" +
        (canRecordSale(sid) ? ' · <button class="link-btn" data-amzsaleopen="' + esc(r.name) + '" type="button">✍️ Amazon Sale</button>' : "") + "</div></td>" +
        "<td>" + formatQty(r.received) + "</td>" +
        "<td>" + formatQty(r.sold) + (r.soldReport > 0 ? '<div class="cell-sub">report ' + formatQty(r.soldReport) + "</div>" : "") + "</td>" +
        '<td class="' + (r.left < 0 ? "left-neg" : "") + '">' + formatQty(r.left) + "</td>" +
        "<td>" + days + "</td></tr>";
      if (open) out += '<tr class="sk-detail-row"><td colspan="5">' + amzDetailRowHtml(r, sid) + "</td></tr>";
      return out;
    }).join("");
    html += '<div class="stock-wrap"><table class="stock"><tr><th>Item</th><th>Received</th><th>Sold</th><th>Left</th><th>Days Left</th></tr>' +
      body + "</table></div>" +
      '<div class="sk-totals"><span>Total Received: <b>' + formatQty(totReceived) + '</b></span>' +
      '<span>Total Left at Amazon: <b>' + formatQty(totLeft) + "</b></span></div>";
    var low = withStock.filter(function (r) { return r.received > 0 && r.left <= 2; });
    if (low.length) {
      html += '<div class="warn">🛒 <b>Amazon par kam stock:</b> ' +
        low.map(function (r) { return esc(r.name) + " (" + formatQty(r.left) + " bacha)"; }).join(", ") +
        " — new order karein.</div>";
    }
    // Opening Stock Reset (v22, owner only): shown only while the
    // store still has an Items-File opening baseline. Removing it
    // returns the store to "No stock at Amazon yet." — the
    // catalogue, waybills and sales records are NOT touched.
    if (isOwner() && rows.some(function (r) { return r.openingReceived > 0; })) {
      html += '<div class="sk-sub" style="margin-top:14px">↺ Opening Stock Reset</div>';
      if (state.amzResetConfirm === sid) {
        html += '<div class="warn">⚠️ <b>Pakka?</b> Is store ka Items File wala opening stock ' +
          '(jo abhi Amazon Received me gin raha hai) khatam ho jayega. Catalogue items, waybills ' +
          'aur sales ko kuch nahi hoga.' +
          '<div class="btn-row"><button class="btn red small" data-amzreset2="' + sid + '" type="button">⚠ Tap again — 0 kar do</button>' +
          '<button class="btn secondary small" data-amzresetcancel="1" type="button">Cancel</button></div></div>';
      } else {
        html += '<p class="small mut" style="margin:4px 0 0">Galti se load ho gaya tha, ya hisaab dobara ' +
          'shuru karna hai? Opening baseline khatam kar dein — store waisa ho jayega jaisa baqi stores hain.</p>' +
          '<div class="btn-row"><button class="btn secondary small" data-amzreset="' + sid + '" type="button">↺ Opening Stock Reset — 0 kar do</button></div>';
      }
    }
    return html + "</div>";
  }
  function amzDetailRowHtml(r, sid) {
    // v20 (owner): the detail shows SALES only — the old snapshot
    // block (last report Left / Reserved / Inbound) is gone. The
    // report figures still live on the amzStock record and drive
    // Sold; they are just not displayed any more.
    var html = '<div class="sk-detail">';
    if (r.openingReceived > 0) {
      html += '<div class="mv-row"><span>🏁 Opening baseline (Items File): ' + formatQty(r.openingReceived) +
        ' were already at Amazon when counting started</span></div>';
    }
    html += '<div class="sk-sub">✍️ Hand-Recorded Amazon Sales</div>';
    if (!r.sales.length) {
      html += '<p class="small mut" style="margin:4px 0 0">No hand-recorded sales yet.</p>';
    } else {
      html += r.sales.map(function (s) {
        var btn = "";
        if (isOwner()) {
          btn = state.amzSaleDelConfirm === s.id
            ? '<button class="btn red small" data-amzsaledel2="' + s.id + '" type="button">⚠ Tap again to delete</button>'
            : '<button class="btn secondary small" data-amzsaledel="' + s.id + '" type="button">Delete</button>';
        } else {
          btn = '<button class="btn secondary small" data-amzsalereqdel="' + s.id + '" type="button">Request Delete</button>';
        }
        return '<div class="mv-row"><span>✍️ Sold × ' + esc(formatQty(s.qty)) + " · " + esc(fmtDate(s.date)) +
          '</span><span class="mv-note">by ' + esc(emailShort(s.by)) + "</span>" + btn + "</div>";
      }).join("");
    }
    if (canRecordSale(sid)) {
      if (state.amzSalePanel === r.name) {
        html += '<div class="sk-sub">✍️ Record an Amazon Sale</div>' +
          '<div class="sale-form"><input class="finput" id="amzSaleQty" type="number" min="0" step="any" placeholder="Qty sold on Amazon">' +
          '<input class="finput" id="amzSaleDate" type="date" value="' + todayStr() + '">' +
          '<button class="btn green small" id="amzSaleSave" type="button">Save Sale</button>' +
          '<button class="btn secondary small" id="amzSaleCancel" type="button">Cancel</button></div>' +
          '<div id="amzSaleErr"></div>';
      } else {
        html += '<div class="btn-row" style="margin-top:10px"><button class="btn green small" data-amzsaleopen="' + esc(r.name) + '" type="button">✍️ Amazon Sale</button></div>';
      }
    }
    return html + "</div>";
  }
  function stockLocHeadHtml(sid, visible) {
    return '<div class="mb">' + storePickHtml("skStore", visible, sid) + "</div>" +
      '<div class="toggle mb" id="skLoc">' +
      '<button data-loc="godown" class="' + (state.stockLoc !== "amazon" ? "on" : "") + '">🏠 Godown</button>' +
      '<button data-loc="amazon" class="' + (state.stockLoc === "amazon" ? "on" : "") + '">🛒 Amazon</button></div>' +
      (canFlow()
        ? '<div class="btn-row" style="margin:0 0 12px"><button class="btn secondary small" id="amzImportBtn" type="button">📥 Amazon Report — Import</button>' +
          '<input type="file" id="amzFile" accept=".txt,.csv,.tsv,text/plain,text/csv" style="display:none"></div>'
        : "");
  }
  function stockView() {
    var d = db();
    var sid = state.stockStoreId || (isOwner() || isStock() ? d.stores[0].id : myStoreId());
    var visible = d.stores.filter(function (s) { return canSeeStore(s.id); });
    if (state.stockLoc === "amazon") {
      return '<div class="view">' + stockLocHeadHtml(sid, visible) + stockAmzHtml(sid) + "</div>";
    }
    var rg = stockRange();
    var rows = stockDetail(sid);
    var html = '<div class="view">' + stockLocHeadHtml(sid, visible) +
      '<div class="card"><h3>📦 Stock — ' + esc(storeName(sid)) + "</h3>" +
      '<div class="sk-filter"><label>From<input class="finput" id="skFrom" type="date" value="' + esc(rg.from) + '"></label>' +
      '<label>To<input class="finput" id="skTo" type="date" value="' + esc(rg.to) + '"></label>' +
      (rg.active ? '<button class="btn secondary small" id="skClear" type="button">✕ All time</button>' : "") + "</div>" +
      (rg.active ? '<p class="small mut">Showing Received / Sold for ' + (rg.from ? esc(fmtDate(rg.from)) : "the beginning") + " – " + esc(fmtDate(rg.to)) + " · Received value at purchase rates. Left, Rate &amp; Value are all-time.</p>" : "");
    if (!rows.length) html += '<div class="empty">No items yet. Stock appears here from purchases and packed boxes.</div>';
    else {
      var totLeft = 0, totValue = 0;
      var body = rows.map(function (r) {
        totLeft += r.left; totValue += r.stockValue;
        var inQty = r.inQty, inVal = r.inAmount, soldQty = r.flowQty;
        if (rg.active) {
          inQty = 0; inVal = 0; soldQty = 0;
          r.movements.forEach(function (m) {
            if (!inStockRange(m.date, rg)) return;
            if (m.kind === "in") { inQty += m.qty; inVal += m.amount; }
            if (m.kind === "flow") soldQty += m.qty;
          });
        }
        var thumb = itemThumbHtml(r.name);
        var open = state.stockOpen === r.name;
        var out = "<tr><td>" + (thumb ? '<span class="stock-item">' + thumb + "<span>" + esc(r.name) + "</span></span>" : esc(r.name)) +
          '<div class="cell-sub"><button class="link-btn" data-skopen="' + esc(r.name) + '" type="button">' + (open ? "▲ Hide dates" : "📅 Date-wise") + "</button>" +
          (canRecordSale(sid) ? ' · <button class="link-btn" data-saleopen="' + esc(r.name) + '" type="button">🛒 Record Sale</button>' : "") + "</div></td>" +
          "<td>" + formatQty(inQty) + (rg.active ? '<div class="cell-sub">' + fmtR(inVal) + "</div>" : "") + "</td>" +
          "<td>" + formatQty(soldQty) + "</td>" +
          '<td class="' + (r.left < 0 ? "left-neg" : "") + '">' + formatQty(r.left) + "</td>" +
          "<td>" + fmtR(r.avgRate) + "</td><td>" + fmtR(r.stockValue) + "</td></tr>";
        if (open) out += '<tr class="sk-detail-row"><td colspan="6">' + stockDetailRowHtml(r, sid, rg) + "</td></tr>";
        return out;
      }).join("");
      html += '<div class="stock-wrap"><table class="stock"><tr><th>Item</th><th>Received</th><th>Sold</th><th>Left</th><th>Rate</th><th>Value</th></tr>' +
        body + "</table></div>" +
        '<div class="sk-totals"><span>Total Left: <b>' + formatQty(totLeft) + '</b></span><span>Total Stock Value: <b>' + fmtR(totValue) + "</b></span></div>" +
        (rows.some(function (r) { return r.left < 0; })
          ? '<div class="warn">⚠️ Some items are negative — more went out in flows than was purchased for this store. Check the purchases and flows.</div>' : "");
    }
    return html + "</div></div>";
  }
  function currentStockStoreId() {
    var d = db();
    return state.stockStoreId || (isOwner() || isStock() ? d.stores[0].id : myStoreId());
  }
  function doSaveSale(sale) {
    return D.add("sales", sale).then(function () {
      state.saleWarn = null; state.salePanel = null;
      toast("Sale recorded ✔");
      render();
    });
  }
  function bindAmzStock() {
    if (state.stockLoc !== "amazon") return;
    var sid = currentStockStoreId();
    document.querySelectorAll("[data-amzopen]").forEach(function (b) {
      b.addEventListener("click", function () {
        var name = b.getAttribute("data-amzopen");
        state.amzOpen = state.amzOpen === name ? null : name;
        render();
      });
    });
    document.querySelectorAll("[data-amzsaleopen]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.amzOpen = b.getAttribute("data-amzsaleopen");
        state.amzSalePanel = b.getAttribute("data-amzsaleopen");
        render();
      });
    });
    var save = $("#amzSaleSave");
    if (save) save.addEventListener("click", function () {
      var qty = parseFloat($("#amzSaleQty").value);
      var date = $("#amzSaleDate").value || todayStr();
      var name = state.amzSalePanel;
      if (!name) return;
      if (!isFinite(qty) || qty <= 0) { $("#amzSaleErr").innerHTML = '<div class="err">Enter the quantity sold on Amazon.</div>'; return; }
      D.add("amzSales", { storeId: sid, itemName: name, qty: qty, date: date, by: state.user.email })
        .then(function () {
          state.amzSalePanel = null;
          toast("Amazon sale recorded ✔");
          render();
        });
    });
    var cancel = $("#amzSaleCancel");
    if (cancel) cancel.addEventListener("click", function () { state.amzSalePanel = null; render(); });
    document.querySelectorAll("[data-amzsaledel]").forEach(function (b) {
      b.addEventListener("click", function () { state.amzSaleDelConfirm = b.getAttribute("data-amzsaledel"); render(); });
    });
    document.querySelectorAll("[data-amzsaledel2]").forEach(function (b) {
      b.addEventListener("click", function () {
        D.remove("amzSales", b.getAttribute("data-amzsaledel2")).then(function () {
          state.amzSaleDelConfirm = null; toast("Amazon sale deleted"); render();
        });
      });
    });
    document.querySelectorAll("[data-amzsalereqdel]").forEach(function (b) {
      b.addEventListener("click", function () {
        var s = (db().amzSales || []).filter(function (x) { return x.id === b.getAttribute("data-amzsalereqdel"); })[0];
        if (!s) return;
        D.add("requests", {
          type: "Delete Record", target: "Amazon Sale", targetId: s.id, storeId: s.storeId,
          requestedBy: state.user.email,
          details: "Delete Amazon sale: " + s.itemName + " × " + formatQty(s.qty) + " on " + fmtDate(s.date) + " (" + storeName(s.storeId) + ")",
          payload: { coll: "amzSales", recordId: s.id, label: "Amazon sale " + s.itemName + " × " + formatQty(s.qty) },
          status: "Pending", decidedBy: ""
        }).then(function () { toast("Delete request sent to owner ✔"); render(); });
      });
    });
  }
  /* Opening Stock Reset (v22, owner only): remove a store's
     Items-File opening baseline so the store returns to the
     pristine "No stock at Amazon yet." state, like the other
     stores. A baseline-only amzStock record (no report activity:
     soldReport 0, no soldDeltas, reserved/inbound 0) is deleted
     outright — including qty-0 baselines. A record that carries
     real report activity is NOT deleted — only its
     openingReceived contribution is zeroed. Catalogue items,
     flows, amzSales and other stores are untouched. With no
     Amazon rows left, no low-stock reminders fire for the store. */
  function resetAmzOpening(sid) {
    var d = db();
    var jobs = [];
    (d.amzStock || []).filter(function (r) { return r.storeId === sid; })
      .forEach(function (r) {
        var baselineOnly = (+r.soldReport || 0) === 0 &&
          !(r.soldDeltas && r.soldDeltas.length) &&
          (+r.reserved || 0) === 0 && (+r.inbound || 0) === 0;
        if (baselineOnly) jobs.push(D.remove("amzStock", r.id));
        else if ((+r.openingReceived || 0) > 0) jobs.push(D.update("amzStock", r.id, { openingReceived: 0 }));
      });
    (d.amzSnapshots || []).filter(function (s) { return s.storeId === sid && s.type === "opening"; })
      .forEach(function (s) { jobs.push(D.remove("amzSnapshots", s.id)); });
    return Promise.all(jobs).then(function () {
      state.amzResetConfirm = null;
      toast("Opening stock reset ✔ — " + storeName(sid) + " Amazon stock 0");
      render();
    });
  }
  function bindStock() {
    bindStorePicker("skStore", function (v) {
      state.stockStoreId = v; state.stockOpen = null; state.salePanel = null; state.saleWarn = null;
      state.amzOpen = null; state.amzSalePanel = null; state.amzResetConfirm = null; render();
    });
    document.querySelectorAll("#skLoc [data-loc]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.stockLoc = b.getAttribute("data-loc");
        state.stockOpen = null; state.salePanel = null; state.saleWarn = null;
        state.amzOpen = null; state.amzSalePanel = null; state.amzResetConfirm = null;
        render();
      });
    });
    var impBtn = $("#amzImportBtn"), impFile = $("#amzFile");
    if (impBtn && impFile) {
      impBtn.addEventListener("click", function () { impFile.click(); });
      impFile.addEventListener("change", function () {
        var file = impFile.files && impFile.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onerror = function () { toast("That file could not be read."); };
        reader.onload = function () {
          var parsed = parseAmzReport(String(reader.result || ""));
          if (parsed.error || !parsed.rows.length) {
            toast(parsed.error || "No product rows found in that file.");
            return;
          }
          state.amzImport = { fileName: file.name, rows: parsed.rows };
          state.view = "amzimport";
          render(); window.scrollTo(0, 0);
        };
        reader.readAsText(file);
        impFile.value = "";
      });
    }
    bindAmzStock();
    document.querySelectorAll("[data-amzreset]").forEach(function (b) {
      b.addEventListener("click", function () { state.amzResetConfirm = b.getAttribute("data-amzreset"); render(); });
    });
    document.querySelectorAll("[data-amzreset2]").forEach(function (b) {
      b.addEventListener("click", function () { resetAmzOpening(b.getAttribute("data-amzreset2")); });
    });
    document.querySelectorAll("[data-amzresetcancel]").forEach(function (b) {
      b.addEventListener("click", function () { state.amzResetConfirm = null; render(); });
    });
    var from = $("#skFrom"), to = $("#skTo");
    if (from) from.addEventListener("change", function () { state.stockFrom = from.value; render(); });
    if (to) to.addEventListener("change", function () { state.stockTo = to.value; render(); });
    var clear = $("#skClear");
    if (clear) clear.addEventListener("click", function () { state.stockFrom = ""; state.stockTo = null; render(); });
    document.querySelectorAll("[data-skopen]").forEach(function (b) {
      b.addEventListener("click", function () {
        var name = b.getAttribute("data-skopen");
        state.stockOpen = state.stockOpen === name ? null : name;
        render();
      });
    });
    document.querySelectorAll("[data-saleopen]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.stockOpen = b.getAttribute("data-saleopen");
        state.salePanel = b.getAttribute("data-saleopen");
        state.saleWarn = null;
        render();
      });
    });
    var sid = currentStockStoreId();
    var save = $("#saleSave");
    if (save) save.addEventListener("click", function () {
      var qty = parseFloat($("#saleQty").value);
      var date = $("#saleDate").value || todayStr();
      var name = state.salePanel;
      if (!name) return;
      if (!isFinite(qty) || qty <= 0) { $("#saleErr").innerHTML = '<div class="err">Enter the quantity sold.</div>'; return; }
      var row = stockDetail(sid).filter(function (r) { return r.name === name; })[0];
      var left = row ? row.left : 0;
      if (qty > left && !state.saleWarn) {
        state.saleWarn = { storeId: sid, name: name, qty: qty, date: date, left: left };
        render();
        return;
      }
      doSaveSale({ storeId: sid, itemName: name, qty: qty, date: date, by: state.user.email });
    });
    var force = $("#saleForce");
    if (force) force.addEventListener("click", function () {
      var sw = state.saleWarn;
      if (sw) doSaveSale({ storeId: sw.storeId, itemName: sw.name, qty: sw.qty, date: sw.date, by: state.user.email });
    });
    var warnCancel = $("#saleWarnCancel");
    if (warnCancel) warnCancel.addEventListener("click", function () { state.saleWarn = null; render(); });
    var cancel = $("#saleCancel");
    if (cancel) cancel.addEventListener("click", function () { state.salePanel = null; render(); });
    document.querySelectorAll("[data-saledel]").forEach(function (b) {
      b.addEventListener("click", function () { state.saleDelConfirm = b.getAttribute("data-saledel"); render(); });
    });
    document.querySelectorAll("[data-saledel2]").forEach(function (b) {
      b.addEventListener("click", function () {
        D.remove("sales", b.getAttribute("data-saledel2")).then(function () {
          state.saleDelConfirm = null; toast("Sale deleted"); render();
        });
      });
    });
    document.querySelectorAll("[data-salereqdel]").forEach(function (b) {
      b.addEventListener("click", function () {
        var s = (db().sales || []).filter(function (x) { return x.id === b.getAttribute("data-salereqdel"); })[0];
        if (!s) return;
        D.add("requests", {
          type: "Delete Record", target: "Sale", targetId: s.id, storeId: s.storeId,
          requestedBy: state.user.email,
          details: "Delete sale: " + s.itemName + " × " + formatQty(s.qty) + " on " + fmtDate(s.date) + " (" + storeName(s.storeId) + ")",
          payload: { coll: "sales", recordId: s.id, label: "Sale " + s.itemName + " × " + formatQty(s.qty) },
          status: "Pending", decidedBy: ""
        }).then(function () { toast("Delete request sent to owner ✔"); render(); });
      });
    });
  }

  /* ---------------- amazon stock ----------------
     Stock's second stage. A completed flow marked "🚀 Sent to
     Amazon" moves its box items into Amazon stock for each
     box's store: Received (from dispatched flows) − hand-recorded
     Amazon sales (amzSales) − report-derived sales (amzStock)
     = LEFT AT AMAZON. Seller Central's "Manage FBA Inventory"
     report is imported to learn what actually sold there: each
     snapshot row is reconciled by GOData.amzReconcile, which
     turns "Amazon says only N are left" into "M more sold". */
  function dateDaysAgo(n) {
    var d = new Date();
    d.setDate(d.getDate() - n);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function amzStockDetail(storeId) {
    var d = db();
    var receivedMap = D.amzReceived(d, storeId);
    var recMap = {};
    (d.amzStock || []).forEach(function (r) {
      if (r.storeId === storeId) recMap[cleanName(r.itemName).toLowerCase()] = r;
    });
    var manualMap = {}, salesMap = {}, display = {};
    Object.keys(receivedMap).forEach(function (n) { display[n.toLowerCase()] = n; });
    (d.amzSales || []).forEach(function (s) {
      if (s.storeId !== storeId) return;
      var k = cleanName(s.itemName).toLowerCase();
      manualMap[k] = (manualMap[k] || 0) + (+s.qty || 0);
      (salesMap[k] = salesMap[k] || []).push(s);
      if (!display[k]) display[k] = s.itemName;
    });
    Object.keys(recMap).forEach(function (k) { if (!display[k]) display[k] = recMap[k].itemName; });
    var cutoff = dateDaysAgo(29); // sold in the last 30 days, today included
    return Object.keys(display).sort().map(function (k) {
      var rec = recMap[k] || {};
      // Received = quantities in dispatched waybills PLUS any
      // opening baseline loaded from an Items File (the owner's
      // prepared per-store list: "this many were already at
      // Amazon when the app started counting"). The baseline
      // lives on the amzStock record as openingReceived so the
      // report reconciliation (received − soldManual − snapLeft)
      // keeps working unchanged on the next real FBA import.
      var received = (receivedMap[display[k]] || 0) + (+rec.openingReceived || 0);
      var soldManual = manualMap[k] || 0;
      var soldReport = +rec.soldReport || 0;
      var sold30 = 0;
      (salesMap[k] || []).forEach(function (s) {
        if (String(s.date || "").slice(0, 10) >= cutoff) sold30 += +s.qty || 0;
      });
      (rec.soldDeltas || []).forEach(function (dl) {
        if (String(dl.date || "").slice(0, 10) >= cutoff) sold30 += +dl.qty || 0;
      });
      var left = received - soldManual - soldReport;
      var sales = (salesMap[k] || []).slice().sort(function (a, b) {
        return String(b.date).localeCompare(String(a.date)) || String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
      });
      return {
        name: display[k], sku: itemSku(display[k]) || rec.sku || "",
        received: received, openingReceived: +rec.openingReceived || 0,
        soldManual: soldManual, soldReport: soldReport,
        sold: soldManual + soldReport, left: left,
        reserved: +rec.reserved || 0, inbound: +rec.inbound || 0,
        lastLeft: rec.lastLeft != null ? +rec.lastLeft : null,
        lastSnapshotDate: rec.lastSnapshotDate || "",
        sold30: sold30,
        daysLeft: sold30 > 0 ? left / (sold30 / 30) : null,
        sales: sales
      };
    });
  }

  /* -------- Seller Central report parsing --------
     The "Manage FBA Inventory" download is tab-delimited (a
     .txt); the same data as CSV is tolerated too. Columns are
     found by header NAME (case-insensitive), never by position,
     because Amazon shuffles/adds columns between versions. */
  function splitCsvLine(line) {
    var out = [], cur = "", inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (inQ) {
        if (ch === '"') {
          if (line.charAt(i + 1) === '"') { cur += '"'; i++; }
          else inQ = false;
        } else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ",") { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(function (c) { return c.trim(); });
  }
  function parseAmzReport(text) {
    var raw = String(text == null ? "" : text).replace(/^﻿/, "");
    var lines = raw.split(/\r\n|\r|\n/).filter(function (l) { return l.trim() !== ""; });
    if (lines.length < 2) return { rows: [], error: "That file has no data rows in it." };
    var isTsv = lines[0].indexOf("\t") >= 0;
    function cells(line) {
      if (isTsv) return line.split("\t").map(function (c) { return c.replace(/^"|"$/g, "").trim(); });
      return splitCsvLine(line);
    }
    var headers = cells(lines[0]).map(function (h) { return h.trim().toLowerCase(); });
    function col() {
      for (var i = 0; i < arguments.length; i++) {
        var ix = headers.indexOf(arguments[i]);
        if (ix >= 0) return ix;
      }
      return -1;
    }
    var iSku = col("sku", "seller-sku", "seller sku");
    var iName = col("product-name", "product name", "title");
    var iLeft = col("afn-fulfillable-quantity", "fulfillable-quantity", "afn-fulfillable-qty");
    var iRes = col("afn-reserved-quantity", "reserved-quantity");
    var iWork = col("inbound-working"), iShip = col("inbound-shipped"), iRecv = col("inbound-receiving");
    if (iSku < 0 || iLeft < 0) {
      return { rows: [], error: "Could not find the sku / afn-fulfillable-quantity columns — is this the Manage FBA Inventory report?" };
    }
    function num(v) {
      var n = parseFloat(String(v == null ? "" : v).replace(/,/g, ""));
      return isFinite(n) ? n : 0;
    }
    function get(c, ix) { return ix >= 0 && ix < c.length ? c[ix] : ""; }
    var rows = [];
    for (var li = 1; li < lines.length; li++) {
      var c = cells(lines[li]);
      var sku = String(get(c, iSku) || "").trim();
      if (!sku) continue;
      rows.push({
        sku: sku, productName: String(get(c, iName) || "").trim(),
        left: num(get(c, iLeft)), reserved: num(get(c, iRes)),
        inbound: num(get(c, iWork)) + num(get(c, iShip)) + num(get(c, iRecv))
      });
    }
    if (!rows.length) return { rows: [], error: "No product rows found in that file." };
    return { rows: rows };
  }
  function skuPrefix(sku) {
    var s = String(sku || "");
    var ix = s.indexOf("-");
    return ix > 0 ? s.slice(0, ix) : s;
  }
  function amzPrefixMap() {
    var s = db().settings || {};
    return (s.amzPrefixes && typeof s.amzPrefixes === "object") ? s.amzPrefixes : {};
  }
  /* Works out, BEFORE anything is saved: which rows match a
     catalogue item (by SKU), which SKU prefixes still need a
     store, the per-store picture, and any item whose Amazon
     Left is about to drop a lot (≥ 5 units vs the app's current
     figure) — the drops are the sales Amazon knows about and
     the app doesn't, so they are worth a second look. */
  function analyzeAmzImport(rows, prefixOverride) {
    // prefixOverride carries the assignments made in the preview
    // (not saved yet) so per-store figures and drop warnings
    // appear as soon as a prefix is picked.
    var map = Object.assign({}, amzPrefixMap(), prefixOverride || {});
    var matched = [], unmatched = [], unknownPrefixes = [], perStore = {}, drops = [];
    var detailCache = {};
    function detailFor(sid) {
      if (!detailCache[sid]) {
        detailCache[sid] = {};
        amzStockDetail(sid).forEach(function (r) { detailCache[sid][r.name.toLowerCase()] = r; });
      }
      return detailCache[sid];
    }
    (rows || []).forEach(function (row) {
      var prefix = skuPrefix(row.sku);
      var storeId = map[prefix] || null;
      if (!storeId && unknownPrefixes.indexOf(prefix) < 0) unknownPrefixes.push(prefix);
      var item = itemBySku(row.sku);
      if (item) {
        var itemName = catalogueRecordName(item);
        matched.push({ row: row, itemName: itemName, storeId: storeId, prefix: prefix });
        if (storeId) {
          perStore[storeId] = perStore[storeId] || { rows: 0, left: 0 };
          perStore[storeId].rows++;
          perStore[storeId].left += row.left;
          var cur = detailFor(storeId)[itemName.toLowerCase()];
          if (cur) {
            var drop = cur.left - row.left;
            if (drop >= 5) drops.push({ itemName: itemName, storeId: storeId, from: cur.left, to: row.left, drop: drop });
          }
        }
      } else {
        unmatched.push({ row: row, storeId: storeId, prefix: prefix });
      }
    });
    return { total: (rows || []).length, matched: matched, unmatched: unmatched,
      unknownPrefixes: unknownPrefixes, perStore: perStore, drops: drops };
  }
  /* Applies a previewed import. choices:
       { prefixStores: {PREFIX: storeId},
         items: {SKU: {action: "existing", itemName} | {action: "new"} | {action: "skip"}} }
     Rows whose prefix has no store, and unmatched SKUs left on
     "skip", are skipped. Everything else is reconciled into
     amzStock, one amzSnapshots record is saved per store, new
     prefix→store assignments are remembered in settings, and
     SKU assignments are written onto the catalogue items. */
  function applyAmzImport(rows, choices) {
    choices = choices || {};
    var prefixMap = Object.assign({}, amzPrefixMap(), choices.prefixStores || {});
    var itemChoices = choices.items || {};
    var importDate = todayStr();
    var applied = 0, skipped = 0, created = 0;
    var snapRows = {};
    var chain = Promise.resolve();
    (rows || []).forEach(function (row) {
      chain = chain.then(function () {
        var storeId = prefixMap[skuPrefix(row.sku)] || null;
        if (!storeId) { skipped++; return null; }
        var item = itemBySku(row.sku);
        var itemName = item ? catalogueRecordName(item) : null;
        var pre = Promise.resolve();
        if (!itemName) {
          var ch = itemChoices[row.sku];
          if (!ch || ch.action === "existing") {
            var target = ch && ch.itemName ? itemRecord(ch.itemName) : null;
            if (!target) { skipped++; return null; }
            itemName = catalogueRecordName(target);
            pre = D.update("items", target.id, { sku: row.sku });
          } else if (ch.action === "new") {
            itemName = cleanName(row.productName) || row.sku;
            created++;
            pre = D.add("items", { name: itemName, sku: row.sku, image: "", addedBy: state.user ? state.user.email : "" });
          } else { skipped++; return null; }
        }
        return pre.then(function () {
          var det = amzStockDetail(storeId).filter(function (r) {
            return r.name.toLowerCase() === itemName.toLowerCase();
          })[0];
          var existing = (db().amzStock || []).filter(function (r) {
            return r.storeId === storeId && cleanName(r.itemName).toLowerCase() === itemName.toLowerCase();
          })[0];
          var res = D.amzReconcile(existing ? existing.soldReport : 0,
            det ? det.received : 0, det ? det.soldManual : 0, row.left);
          var deltas = existing && existing.soldDeltas ? existing.soldDeltas.slice() : [];
          if (res.delta > 0) deltas.push({ date: importDate, qty: res.delta });
          var patch = { sku: row.sku, soldReport: res.soldReport, reserved: row.reserved,
            inbound: row.inbound, lastLeft: row.left, lastSnapshotDate: importDate, soldDeltas: deltas };
          applied++;
          (snapRows[storeId] = snapRows[storeId] || []).push({
            sku: row.sku, itemName: itemName, left: row.left, reserved: row.reserved, inbound: row.inbound
          });
          if (existing) return D.update("amzStock", existing.id, patch);
          return D.add("amzStock", Object.assign({ storeId: storeId, itemName: itemName }, patch));
        });
      });
    });
    return chain.then(function () {
      var jobs = [];
      if (choices.prefixStores && Object.keys(choices.prefixStores).length) {
        jobs.push(D.saveSettings({ amzPrefixes: prefixMap }));
      }
      Object.keys(snapRows).forEach(function (sid) {
        jobs.push(D.add("amzSnapshots", {
          storeId: sid, date: importDate, by: state.user ? state.user.email : "", rows: snapRows[sid]
        }));
      });
      return Promise.all(jobs);
    }).then(function () {
      return { applied: applied, skipped: skipped, created: created };
    });
  }
  function prefixKey(prefix) { return String(prefix || "").replace(/[^A-Za-z0-9]/g, "_"); }
  function amzImportView() {
    if (!state.amzImport) return '<div class="view"><div class="empty">No report loaded.</div></div>';
    var rows = state.amzImport.rows;
    var an = analyzeAmzImport(rows, state.amzImport.prefixChoices || {});
    var d = db();
    var html = '<div class="view">' +
      '<button class="btn secondary small" id="amzImpBack">← Back to Stock</button>' +
      '<div class="card" style="margin-top:12px"><h3>📥 Amazon Report — Preview</h3>' +
      '<p class="small mut">File: ' + esc(state.amzImport.fileName || "report") + " · " + an.total +
      " product rows. <b>Nothing is saved until you tap Apply Import.</b></p>" +
      '<div class="pgrid">' +
      '<div class="pcell"><span class="plabel">Matched Items</span><span class="pval">' + an.matched.length + "</span></div>" +
      '<div class="pcell"><span class="plabel">New / Unmatched SKUs</span><span class="pval">' + an.unmatched.length + "</span></div>" +
      '<div class="pcell"><span class="plabel">Stores in Report</span><span class="pval">' +
      (Object.keys(an.perStore).length
        ? Object.keys(an.perStore).map(function (sid) { return esc(storeName(sid)); }).join(", ")
        : "—") + "</span></div>" +
      "</div></div>";
    if (an.unknownPrefixes.length) {
      html += '<div class="card"><h3>🏪 Which store is each SKU prefix?</h3>' +
        '<p class="small mut">These prefixes are new — assign each one to its store once and the app remembers it for every future import.</p>';
      var savedChoices = state.amzImport.prefixChoices || {};
      an.unknownPrefixes.forEach(function (p) {
        html += '<label class="flabel">Prefix “' + esc(p) + '-…” belongs to</label>' +
          storePickHtml("amzPre_" + prefixKey(p), d.stores, savedChoices[p] || d.stores[0].id);
      });
      html += "</div>";
    }
    if (an.drops.length) {
      html += '<div class="warn">⚠️ <b>Amazon Left is about to drop a lot</b> — these items sold on Amazon since the last report:<br>' +
        an.drops.map(function (dr) {
          return esc(dr.itemName) + " (" + esc(storeName(dr.storeId)) + "): " + formatQty(dr.from) + " → " + formatQty(dr.to) +
            " — " + formatQty(dr.drop) + " sold";
        }).join("<br>") + "</div>";
    }
    Object.keys(an.perStore).forEach(function (sid) {
      var ps = an.perStore[sid];
      html += '<div class="list-row"><div class="lr-top"><span class="lr-title">' + esc(storeName(sid)) + '</span>' +
        '<span class="lr-amt">' + ps.rows + " items · Left " + formatQty(ps.left) + "</span></div></div>";
    });
    if (an.matched.length) {
      html += '<div class="section-title">Matched — will update</div>' + an.matched.map(function (m) {
        return '<div class="list-row"><div class="lr-top"><span class="lr-title">' + esc(m.itemName) + '</span>' +
          '<span class="lr-amt">Left ' + formatQty(m.row.left) + "</span></div>" +
          '<div class="lr-sub">SKU ' + esc(m.row.sku) + " · " + (m.storeId ? esc(storeName(m.storeId)) : "store: assign the “" + esc(m.prefix) + "” prefix above") +
          "</div></div>";
      }).join("");
    }
    if (an.unmatched.length) {
      var savedItemChoices = state.amzImport.itemChoices || {};
      html += '<div class="section-title">Unmatched SKUs — aap batayein</div>' +
        '<p class="small mut" style="margin:0 2px 8px">In SKUs ka item app ko nahi mila. Har ek ko kisi saved item se jod dein, naya item bana dein, ya skip kar dein (skip wali rows save nahi hongi).</p>' +
        an.unmatched.map(function (m) {
          var savedVal = savedItemChoices[m.row.sku] || "";
          var itemOpts = (d.items || []).map(function (it) {
            var v = "item:" + catalogueRecordName(it);
            return '<option value="' + esc(v) + '"' + (savedVal === v ? " selected" : "") + ">Assign to: " + esc(catalogueRecordName(it)) + "</option>";
          }).join("");
          return '<div class="list-row"><div class="lr-top"><span class="lr-title">' + esc(m.row.sku) + '</span>' +
            '<span class="lr-amt">Left ' + formatQty(m.row.left) + "</span></div>" +
            '<div class="lr-sub">' + esc(m.row.productName || "") + "</div>" +
            '<label class="flabel">This SKU is</label>' +
            '<select class="finput" data-amzchoice data-sku="' + esc(m.row.sku) + '">' +
            '<option value=""' + (savedVal === "" ? " selected" : "") + ">⏭ Skip this row</option>" +
            '<option value="new"' + (savedVal === "new" ? " selected" : "") + ">➕ Create new item (product name se)</option>" +
            itemOpts + "</select></div>";
        }).join("");
    }
    html += '<div id="amzImpErr"></div>' +
      '<div class="btn-row"><button class="btn green" id="amzImpApply">✔ Apply Import</button>' +
      '<button class="btn secondary" id="amzImpCancel">Cancel</button></div></div>';
    return html;
  }
  function bindAmzImport() {
    var back = $("#amzImpBack");
    if (back) back.addEventListener("click", function () {
      state.amzImport = null; state.view = "stock"; render(); window.scrollTo(0, 0);
    });
    var cancel = $("#amzImpCancel");
    if (cancel) cancel.addEventListener("click", function () {
      state.amzImport = null; state.view = "stock"; render(); window.scrollTo(0, 0);
    });
    if (!state.amzImport) return;
    if (!state.amzImport.prefixChoices) state.amzImport.prefixChoices = {};
    if (!state.amzImport.itemChoices) state.amzImport.itemChoices = {};
    var an = analyzeAmzImport(state.amzImport.rows, state.amzImport.prefixChoices);
    an.unknownPrefixes.forEach(function (p) {
      bindStorePicker("amzPre_" + prefixKey(p), function (v) {
        // Remember the assignment and re-render so the store
        // summary + drop warnings for this prefix appear at once.
        state.amzImport.prefixChoices[p] = v;
        render();
      });
    });
    document.querySelectorAll("[data-amzchoice]").forEach(function (sel) {
      sel.addEventListener("change", function () {
        state.amzImport.itemChoices[sel.getAttribute("data-sku")] = sel.value;
      });
    });
    var apply = $("#amzImpApply");
    if (apply) apply.addEventListener("click", function () {
      var choices = { prefixStores: {}, items: {} };
      an.unknownPrefixes.forEach(function (p) {
        choices.prefixStores[p] = state.amzImport.prefixChoices[p] || pickVal("amzPre_" + prefixKey(p));
      });
      document.querySelectorAll("[data-amzchoice]").forEach(function (sel) {
        var sku = sel.getAttribute("data-sku"), v = sel.value;
        if (v === "new") choices.items[sku] = { action: "new" };
        else if (v.indexOf("item:") === 0) choices.items[sku] = { action: "existing", itemName: v.slice(5) };
        else choices.items[sku] = { action: "skip" };
      });
      applyAmzImport(state.amzImport.rows, choices).then(function (res) {
        state.amzImport = null;
        state.view = "stock"; state.stockLoc = "amazon";
        toast("Amazon report applied ✔ — " + res.applied + " updated" +
          (res.created ? ", " + res.created + " new items" : "") +
          (res.skipped ? ", " + res.skipped + " skipped" : ""));
        render(); window.scrollTo(0, 0);
      });
    });
  }

  /* ---------------- items file (prepared per-store list) ----------------
     The owner receives a prepared JSON file per store (built
     from that store's Seller Central product list): each item's
     short name, Amazon SKU, ASIN, product photo and the quantity
     currently at Amazon. Loading it pre-fills the catalogue so
     nobody types names again, and each item's qty becomes its
     OPENING Amazon-stock baseline for that store. Item identity
     is the SKU (case-insensitive), falling back to the name —
     the same two keys the rest of the app uses. */
  function normalizeItemsFile(json) {
    if (!json || typeof json !== "object" || !Array.isArray(json.items)) return null;
    var bySku = {}, order = [], invalid = 0;
    json.items.forEach(function (raw) {
      if (!raw || typeof raw !== "object") { invalid++; return; }
      var name = cleanName(raw.name);
      var sku = String(raw.sku == null ? "" : raw.sku).trim();
      if (!name || !sku) { invalid++; return; }
      var qty = null;
      if (raw.qty != null && raw.qty !== "") {
        var q = parseFloat(raw.qty);
        if (isFinite(q) && q >= 0) qty = q;
      }
      var key = sku.toLowerCase();
      if (!bySku[key]) order.push(key);
      bySku[key] = { // a repeated SKU: the last row wins
        name: name, sku: sku,
        asin: String(raw.asin == null ? "" : raw.asin).trim(),
        qty: qty,
        image: (typeof raw.image === "string" && raw.image.indexOf("data:image/") === 0) ? raw.image : null
      };
    });
    return {
      storeId: typeof json.storeId === "string" ? json.storeId : "",
      storeName: cleanName(json.storeName || ""),
      items: order.map(function (k) { return bySku[k]; }),
      invalid: invalid
    };
  }
  /* Does this item already have Amazon numbers for this store —
     dispatched waybills, an amzStock record, hand-recorded
     Amazon sales, or a previous snapshot/opening row? When it
     does, an Items File must NOT touch its figures: the opening
     baseline is a starting line, not an overwrite. */
  function amzHasData(storeId, itemName) {
    var d = db(), key = cleanName(itemName).toLowerCase();
    if (!storeId || !key) return false;
    var received = D.amzReceived(d, storeId);
    var hasFlow = Object.keys(received).some(function (n) {
      return n.toLowerCase() === key && received[n] > 0;
    });
    if (hasFlow) return true;
    function same(r) { return r.storeId === storeId && cleanName(r.itemName).toLowerCase() === key; }
    if ((d.amzStock || []).some(same)) return true;
    if ((d.amzSales || []).some(same)) return true;
    return (d.amzSnapshots || []).some(function (sn) {
      return sn.storeId === storeId && (sn.rows || []).some(function (r) {
        return cleanName(r.itemName).toLowerCase() === key;
      });
    });
  }
  /* Preview analysis, before anything is saved: for every file
     row — is it a new catalogue item or an update (matched by
     SKU, else by name), and will its qty become an opening
     baseline or be skipped because Amazon counting already
     started for that item+store? */
  function analyzeItemsFile(data, storeId) {
    var rows = (data.items || []).map(function (fi) {
      var existing = itemBySku(fi.sku) || itemRecord(fi.name);
      var itemName = existing ? catalogueRecordName(existing) : fi.name;
      var baseline = "none";
      if (fi.qty != null) baseline = amzHasData(storeId, itemName) ? "started" : "opening";
      return { fileItem: fi, existing: existing, isUpdate: !!existing, itemName: itemName, baseline: baseline };
    });
    var t = { count: rows.length, totalQty: 0, newCount: 0, updateCount: 0, openingCount: 0, startedCount: 0 };
    rows.forEach(function (r) {
      if (r.fileItem.qty != null) t.totalQty += r.fileItem.qty;
      if (r.isUpdate) t.updateCount++; else t.newCount++;
      if (r.baseline === "opening") t.openingCount++;
      if (r.baseline === "started") t.startedCount++;
    });
    return { rows: rows, totals: t };
  }
  /* Applies a previewed Items File for one store. Catalogue
     first (create or update by SKU/name — name, asin, photo
     when the file provides one, and the store tag), then, per
     item whose Amazon counting has NOT started, an amzStock
     opening baseline (openingReceived = qty) plus one shared
     amzSnapshots record of type "opening". Re-loading the same
     file is safe: the second pass finds Amazon data everywhere
     and skips every number. */
  function applyItemsFile(data, storeId) {
    var today = todayStr();
    var created = 0, updated = 0, baselines = 0, skippedNumbers = 0;
    var snapRows = [];
    var chain = Promise.resolve();
    (data.items || []).forEach(function (fi) {
      chain = chain.then(function () {
        var target = itemBySku(fi.sku) || itemRecord(fi.name);
        // Amazon figures are keyed by the item's existing name;
        // remember it before a possible rename via the patch.
        var dataName = target ? catalogueRecordName(target) : fi.name;
        var patch = { name: fi.name, sku: fi.sku, asin: fi.asin, storeId: storeId || null };
        if (fi.image) patch.image = fi.image;
        var job;
        if (target) { updated++; job = D.update("items", target.id, patch); }
        else {
          created++;
          job = D.add("items", Object.assign({ image: "", addedBy: state.user ? state.user.email : "" }, patch));
        }
        return job.then(function () {
          if (fi.qty == null) return null;
          if (amzHasData(storeId, dataName)) { skippedNumbers++; return null; }
          baselines++;
          snapRows.push({ sku: fi.sku, itemName: dataName, left: fi.qty, reserved: 0, inbound: 0 });
          return D.add("amzStock", {
            storeId: storeId, itemName: dataName, sku: fi.sku,
            openingReceived: fi.qty, soldReport: 0, reserved: 0, inbound: 0,
            lastLeft: fi.qty, lastSnapshotDate: today, soldDeltas: []
          });
        });
      });
    });
    return chain.then(function () {
      if (!snapRows.length) return null;
      return D.add("amzSnapshots", {
        storeId: storeId, date: today, by: state.user ? state.user.email : "",
        type: "opening", rows: snapRows
      });
    }).then(function () {
      return { created: created, updated: updated, baselines: baselines, skippedNumbers: skippedNumbers };
    });
  }
  function itemsFileView() {
    if (!state.itemsFile) return '<div class="view"><div class="empty">No items file loaded.</div></div>';
    var d = db();
    var data = state.itemsFile.data;
    var sid = state.itemsFile.storeId;
    var an = analyzeItemsFile(data, sid);
    var t = an.totals;
    var html = '<div class="view">' +
      '<button class="btn secondary small" id="ifBack">← Back to Settings</button>' +
      '<div class="card" style="margin-top:12px"><h3>📥 Load Items File — Preview</h3>' +
      '<p class="small mut">File: ' + esc(state.itemsFile.fileName || "items.json") +
      (data.storeName ? " · file store: " + esc(data.storeName) : "") +
      ". <b>Nothing is saved until you tap Load Items.</b></p>" +
      '<label class="flabel">Items belong to store</label>' +
      storePickHtml("ifStore", d.stores, sid) +
      '<div class="pgrid" style="margin-top:10px">' +
      '<div class="pcell"><span class="plabel">Items</span><span class="pval">' + t.count + "</span></div>" +
      '<div class="pcell"><span class="plabel">Total Qty at Amazon</span><span class="pval">' + formatQty(t.totalQty) + "</span></div>" +
      '<div class="pcell"><span class="plabel">New Items</span><span class="pval">' + t.newCount + "</span></div>" +
      '<div class="pcell"><span class="plabel">Updates</span><span class="pval">' + t.updateCount + "</span></div>" +
      '<div class="pcell"><span class="plabel">Opening Baselines</span><span class="pval">' + t.openingCount + "</span></div>" +
      '<div class="pcell"><span class="plabel">Numbers Skipped</span><span class="pval">' + t.startedCount + "</span></div>" +
      "</div>" +
      (data.invalid ? '<p class="small mut" style="margin:8px 0 0">⚠ ' + data.invalid + " row(s) in the file had no name or SKU and will be ignored.</p>" : "") +
      "</div>";
    html += an.rows.map(function (r) {
      var fi = r.fileItem;
      var badges = r.isUpdate
        ? '<span class="badge grey">✏ Update</span>'
        : '<span class="badge purple">➕ New</span>';
      if (r.baseline === "started") {
        badges += ' <span class="badge pending">stock already started — numbers skipped</span>';
      } else if (r.baseline === "opening") {
        badges += ' <span class="badge approved">🏁 opening baseline</span>';
      }
      var thumb = fi.image
        ? '<img class="if-thumb" src="' + fi.image + '" alt="">'
        : '<span class="if-ph">📦</span>';
      return '<div class="list-row"><div class="if-row">' + thumb +
        '<div class="grow"><div class="lr-title">' + esc(fi.name) + "</div>" +
        '<div class="lr-sub">SKU ' + esc(fi.sku) +
        (fi.asin ? " · ASIN " + esc(fi.asin) : "") +
        (fi.qty != null ? " · Qty at Amazon: " + formatQty(fi.qty) : " · Qty: —") +
        (r.isUpdate && r.itemName !== fi.name ? " · saved item: " + esc(r.itemName) : "") +
        "</div></div>" + badges + "</div></div>";
    }).join("");
    html += '<div class="btn-row"><button class="btn green" id="ifApply">✔ Load Items</button>' +
      '<button class="btn secondary" id="ifCancel">Cancel</button></div></div>';
    return html;
  }
  function bindItemsFile() {
    function leave() {
      state.itemsFile = null; state.view = "settings"; render(); window.scrollTo(0, 0);
    }
    var back = $("#ifBack"); if (back) back.addEventListener("click", leave);
    var cancel = $("#ifCancel"); if (cancel) cancel.addEventListener("click", leave);
    if (!state.itemsFile) return;
    bindStorePicker("ifStore", function (v) {
      // Re-analyse against the newly chosen store: which items
      // already have Amazon numbers can differ per store.
      state.itemsFile.storeId = v;
      render();
    });
    var apply = $("#ifApply");
    if (apply) apply.addEventListener("click", function () {
      var data = state.itemsFile.data, sid = state.itemsFile.storeId || pickVal("ifStore");
      applyItemsFile(data, sid).then(function (res) {
        state.itemsFile = null;
        state.view = "settings";
        toast("Items loaded ✔ — " + res.created + " new, " + res.updated + " updated, " +
          res.baselines + " opening baselines" +
          (res.skippedNumbers ? ", " + res.skippedNumbers + " numbers skipped" : ""));
        render(); window.scrollTo(0, 0);
      });
    });
  }

  /* ---------------- orders ----------------
     An order is a stock request sent to a supplier: pick the
     store, pick the supplier, list items + quantities, save —
     then send it straight to the supplier's WhatsApp with one
     tap. Order numbers are a global sequence from 1001.
     Visibility: owner & stock see all orders; a manager only
     their own store's. */
  function ordersArr() { return db().orders || []; }
  function canSeeOrder(o) {
    if (!o) return false;
    if (isOwner() || isStock()) return true;
    return o.storeId === myStoreId();
  }
  function canActOrder(o) { // mark received: owner, stock, or the order's store manager
    if (!o) return false;
    if (isOwner() || isStock()) return true;
    return o.storeId === myStoreId();
  }
  // Edit / delete an order (v20): the owner, the order's creator,
  // or the manager of the order's store. The stock role NEVER
  // edits or deletes orders — view + Mark Received only.
  function canEditOrder(o) {
    if (!o || isStock()) return false;
    if (isOwner()) return true;
    return o.createdBy === state.user.email || o.storeId === myStoreId();
  }
  function nextOrderNo() { return 1001 + ordersArr().length; }
  // The exact text sent to the supplier — plain and complete:
  // order number, date, store, one line per item.
  function orderMessage(o) {
    var lines = [
      "🛒 *NEW ORDER — Grand Operation*",
      "Order No: " + o.orderNo + " · Date: " + fmtDate(o.date),
      "From: " + storeName(o.storeId),
      ""
    ];
    (o.items || []).forEach(function (it) {
      lines.push("• " + it.name + " × " + formatQty(it.qty));
    });
    lines.push("", "Please confirm price & availability. Thank you!");
    return lines.join("\n");
  }
  // Live status line under the order form's supplier field:
  // the saved WhatsApp number, or a quick-add box when missing.
  function ordSupWaHtml() {
    var name = cleanName(state.ordSupplier || "");
    if (!name) return '<p class="small mut" style="margin:6px 2px 0">Pick a supplier to see its WhatsApp number.</p>';
    var num = supplierWhatsApp(name);
    if (num) return '<p class="small" style="margin:6px 2px 0;color:var(--green);font-weight:700">WhatsApp: ' + esc(num) + " ✔</p>";
    return '<p class="small" style="margin:6px 2px 0;color:var(--amber);font-weight:700">⚠ WhatsApp number not saved for ' + esc(name) + "</p>" +
      '<div class="sup-edit" style="margin-top:6px"><input class="finput" id="ordWaNum" inputmode="tel" placeholder="WhatsApp e.g. 0821234567">' +
      '<button class="btn secondary small" id="ordWaSave" type="button">Save Number</button></div>';
  }
  function refreshOrdSupWa() {
    var box = $("#ordSupWa");
    if (!box) return;
    box.innerHTML = ordSupWaHtml();
    var save = $("#ordWaSave");
    if (save) save.addEventListener("click", function () {
      var numEl = $("#ordWaNum");
      readOrderForm();
      upsertSupplierWhatsApp(state.ordSupplier, numEl ? numEl.value : "").then(function (done) {
        if (!done) { toast("Enter a valid WhatsApp number"); return; }
        toast("Supplier WhatsApp saved ✔");
        refreshOrdSupWa();
      });
    });
  }
  function orderCardHtml(o) {
    var wa = supplierWhatsApp(o.supplier);
    var msg = orderMessage(o);
    var received = o.status === "Received";
    var itemsHtml = (o.items || []).map(function (it) {
      var thumb = itemThumbHtml(it.name);
      return '<div class="pitem"><span class="ord-item">' + thumb + "<span>" + esc(it.name) + '</span></span><span>× ' + esc(formatQty(it.qty)) + "</span></div>";
    }).join("");
    var html = '<div class="list-row pcard">' +
      '<div class="pcard-top"><span class="pcard-title">🛒 Order #' + esc(o.orderNo) + '</span>' +
      '<span class="badge ' + (received ? "approved" : "pending") + '">' + (received ? "Received" : "Pending") + "</span></div>" +
      '<div class="pcard-items">' + itemsHtml + "</div>" +
      '<div class="pgrid">' +
      '<div class="pcell"><span class="plabel">Supplier</span><span class="pval">' + esc(o.supplier || "—") + "</span></div>" +
      '<div class="pcell"><span class="plabel">Store</span><span class="pval">' + esc(storeName(o.storeId)) + "</span></div>" +
      '<div class="pcell"><span class="plabel">Date</span><span class="pval">' + esc(fmtDate(o.date)) + "</span></div>" +
      '<div class="pcell"><span class="plabel">Ordered By</span><span class="pval" title="' + esc(o.createdBy || "") + '">' + esc(emailShort(o.createdBy)) + "</span></div>" +
      (received && o.receivedDate ? '<div class="pcell"><span class="plabel">Received</span><span class="pval">' + esc(fmtDate(o.receivedDate)) + "</span></div>" : "") +
      (o.sentAt ? '<div class="pcell"><span class="plabel">Sent on WhatsApp</span><span class="pval">✔ ' + esc(fmtDate(o.sentAt)) + "</span></div>" : "") +
      "</div>";
    var btns = "";
    if (wa) {
      btns += '<a class="btn wa small" style="text-decoration:none" target="_blank" rel="noopener" data-ordsend="' + o.id +
        '" href="https://wa.me/' + wa + "?text=" + encodeURIComponent(msg) + '">📲 Send on WhatsApp</a>';
    } else {
      btns += '<span class="small mut" style="align-self:center">⚠ No WhatsApp number saved for this supplier.</span>';
    }
    btns += '<button class="btn secondary small" data-ordcopy="' + o.id + '" type="button">📋 Copy Order</button>';
    if (canEditOrder(o)) {
      btns += '<button class="btn secondary small" data-ordedit="' + o.id + '" type="button">✏️ Edit</button>';
    }
    if (!received && canActOrder(o)) {
      btns += '<button class="btn green small" data-ordrecv="' + o.id + '" type="button">✔ Mark Received</button>';
    }
    if (received && isOwner()) {
      btns += '<button class="btn secondary small" data-ordreopen="' + o.id + '" type="button">↩ Reopen</button>';
    }
    if (canEditOrder(o)) {
      btns += state.ordDelConfirm === o.id
        ? '<button class="btn red small" data-orddel2="' + o.id + '" type="button">⚠ Tap again to delete</button>'
        : '<button class="btn red small" data-orddel="' + o.id + '" type="button">Delete</button>';
    }
    return html + '<div class="btn-row">' + btns + "</div></div>";
  }
  function ordersView() {
    var d = db();
    if (!state.ordItems.length) state.ordItems = [{ name: "", qty: "" }];
    // Same two-row layout as the bill lines (v20): item name on
    // its own full-width row, Qty labelled on the row below.
    var linesHtml = state.ordItems.map(function (it, i) {
      return '<div class="item-line order-line">' +
        '<div class="line-main">' +
        lineMediaHtml("order", i, it.name) +
        '<div class="combo"><input class="finput od-name combo-input" data-i="' + i + '" placeholder="Item name" autocomplete="off" value="' + esc(it.name) + '">' +
        suggestListHtml("odList" + i) + "</div>" +
        '<button class="icon-btn od-del" data-i="' + i + '" type="button" title="Remove item">×</button></div>' +
        '<div class="line-nums one"><label class="ln-field"><span>Qty</span>' +
        '<input class="finput od-qty" data-i="' + i + '" type="number" min="0" step="any" placeholder="Qty" value="' + esc(it.qty) + '"></label></div>' +
        "</div>";
    }).join("");
    var list = ordersArr().filter(canSeeOrder)
      .sort(function (a, b) { return String(b.createdAt || "").localeCompare(String(a.createdAt || "")); });
    var html = '<div class="view">' +
      '<div class="card"><h3>' + (state.ordEditId ? "✏️ Edit Order" : "🛒 New Order") + "</h3>" +
      '<label class="flabel">Store (ordering for)</label>' +
      ((isOwner() || isStock())
        ? storePickHtml("ordStore", d.stores, state.ordStore || d.stores[0].id)
        : '<input class="finput" value="' + esc(storeName(myStoreId())) + '" disabled>') +
      '<label class="flabel">Supplier</label><div class="combo">' +
      '<input class="finput combo-input" id="ordSupplier" placeholder="Type supplier name" autocomplete="off" value="' + esc(state.ordSupplier || "") + '">' +
      suggestListHtml("ordSupplierList") + "</div>" +
      '<div id="ordSupWa">' + ordSupWaHtml() + "</div>" +
      '<label class="flabel">Items to Order</label>' +
      linesHtml +
      '<input type="file" id="odImgCam" accept="image/*" capture="environment" style="display:none">' +
      '<button class="btn secondary small" id="ordAddItem" type="button">+ Add Item</button>' +
      '<label class="flabel">Date</label><input class="finput" id="ordDate" type="date" value="' + esc(state.ordDate || todayStr()) + '">' +
      '<div id="ordErr"></div>' +
      '<div class="btn-row"><button class="btn" id="ordSave">' + (state.ordEditId ? "Save Changes" : "Save Order") + "</button>" +
      (state.ordEditId ? '<button class="btn secondary" id="ordCancelEdit" type="button">Cancel Edit</button>' : "") + "</div></div>" +
      '<div class="section-title">Orders</div>';
    if (!list.length) html += '<div class="empty"><span class="big">🛒</span>No orders yet.</div>';
    html += list.map(orderCardHtml).join("");
    return html + "</div>";
  }
  function readOrderForm() {
    state.ordItems = state.ordItems.map(function (it, i) {
      var n = document.querySelector('.od-name[data-i="' + i + '"]');
      var q = document.querySelector('.od-qty[data-i="' + i + '"]');
      return { name: n ? n.value : it.name, qty: q ? q.value : it.qty };
    });
    if (!state.ordItems.length) state.ordItems = [{ name: "", qty: "" }];
    var sup = $("#ordSupplier"); if (sup) state.ordSupplier = sup.value;
    var dt = $("#ordDate"); if (dt) state.ordDate = dt.value;
    if (document.getElementById("pk-ordStore")) state.ordStore = pickerVals.ordStore;
    return state.ordItems;
  }
  function bindOrders() {
    bindStorePicker("ordStore", function (v) { readOrderForm(); state.ordStore = v; });
    var sup = $("#ordSupplier");
    if (sup) {
      sup.addEventListener("input", function () {
        state.ordSupplier = sup.value;
        refreshOrdSupWa();
      });
      bindAutocomplete(sup, $("#ordSupplierList"), supplierNames, function (value) {
        state.ordSupplier = value;
        refreshOrdSupWa();
      });
    }
    refreshOrdSupWa();
    document.querySelectorAll(".od-name").forEach(function (inp) {
      inp.addEventListener("input", function () {
        readOrderForm();
        refreshLineMedia("order", +inp.getAttribute("data-i"));
      });
      bindAutocomplete(inp, document.getElementById("odList" + inp.getAttribute("data-i")), function () {
        return itemNames((isOwner() || isStock())
          ? (pickVal("ordStore") || state.ordStore || null) : myStoreId());
      }, function () {
        readOrderForm();
        refreshLineMedia("order", +inp.getAttribute("data-i"));
      });
    });
    document.querySelectorAll(".od-del").forEach(function (b) {
      b.addEventListener("click", function () {
        readOrderForm();
        state.ordItems.splice(+b.getAttribute("data-i"), 1);
        if (!state.ordItems.length) state.ordItems = [{ name: "", qty: "" }];
        render();
      });
    });
    var add = $("#ordAddItem");
    if (add) add.addEventListener("click", function () {
      readOrderForm(); state.ordItems.push({ name: "", qty: "" }); render();
    });
    var odImg = $("#odImgCam");
    if (odImg) odImg.addEventListener("change", function () {
      handleItemImageFile("order", odImg.files && odImg.files[0]);
      odImg.value = "";
    });
    var save = $("#ordSave");
    if (save) save.addEventListener("click", function () {
      readOrderForm();
      var err = $("#ordErr");
      var supplier = cleanName(state.ordSupplier || "");
      var items = state.ordItems
        .filter(function (it) { return cleanName(it.name) && parseFloat(it.qty) > 0; })
        .map(function (it) { return { name: cleanName(it.name), qty: parseFloat(it.qty) || 0 }; });
      if (!supplier) { err.innerHTML = '<div class="err">Choose or type the supplier name.</div>'; return; }
      if (!items.length) { err.innerHTML = '<div class="err">Add at least one item with a quantity.</div>'; return; }
      var storeId = (isOwner() || isStock()) ? (state.ordStore || db().stores[0].id) : myStoreId();
      var quickEl = $("#ordWaNum");
      var quickNum = quickEl ? quickEl.value : "";
      var pre = quickNum ? upsertSupplierWhatsApp(supplier, quickNum) : ensureSupplierCatalogue(supplier);
      // Order item names deliberately do NOT join the catalogue
      // (v20: catalogue is explicit — Items Files + Settings only).
      var editId = state.ordEditId;
      pre.then(function () {
        if (editId) {
          return D.update("orders", editId, {
            storeId: storeId, supplier: supplier, items: items, date: state.ordDate || todayStr()
          }).then(function () { return { id: editId, edited: true }; });
        }
        return D.add("orders", {
          orderNo: nextOrderNo(), storeId: storeId, supplier: supplier,
          items: items, date: state.ordDate || todayStr(), status: "Pending",
          createdBy: state.user.email, sentAt: "", receivedDate: ""
        });
      }).then(function (saved) {
        state.ordItems = [{ name: "", qty: "" }];
        state.ordSupplier = ""; state.ordDate = null; state.ordEditId = null;
        if (saved.edited) {
          var eo = ordersArr().filter(function (x) { return x.id === saved.id; })[0];
          toast("Order #" + (eo ? eo.orderNo : "") + " updated ✔");
          render();
          return;
        }
        // v20 (owner): saving a NEW order sends it in the same
        // action — when the supplier has a WhatsApp number, stamp
        // sentAt and open wa.me with the order message right away.
        // No number saved → the order just saves (the card's
        // 📲 Send button stays as the re-send route either way).
        var wa = supplierWhatsApp(supplier);
        if (wa) {
          var full = ordersArr().filter(function (x) { return x.id === saved.id; })[0] || saved;
          toast("Order #" + saved.orderNo + " saved ✔ — WhatsApp khul raha hai…");
          try { window.open("https://wa.me/" + wa + "?text=" + encodeURIComponent(orderMessage(full)), "_blank"); } catch (e) {}
          D.update("orders", saved.id, { sentAt: todayStr() }).then(function () { render(); });
        } else {
          toast("Order #" + saved.orderNo + " saved ✔");
          render();
        }
      });
    });
    document.querySelectorAll("[data-ordedit]").forEach(function (b) {
      b.addEventListener("click", function () {
        var o = ordersArr().filter(function (x) { return x.id === b.getAttribute("data-ordedit"); })[0];
        if (!o) return;
        state.ordEditId = o.id;
        state.ordStore = o.storeId;
        state.ordSupplier = o.supplier || "";
        state.ordItems = (o.items || []).map(function (it) { return { name: it.name, qty: String(it.qty) }; });
        if (!state.ordItems.length) state.ordItems = [{ name: "", qty: "" }];
        state.ordDate = o.date || todayStr();
        render();
        window.scrollTo(0, 0);
      });
    });
    var cancelEdit = $("#ordCancelEdit");
    if (cancelEdit) cancelEdit.addEventListener("click", function () {
      state.ordEditId = null;
      state.ordItems = [{ name: "", qty: "" }];
      state.ordSupplier = ""; state.ordDate = null;
      render();
    });
    document.querySelectorAll("[data-ordsend]").forEach(function (a) {
      a.addEventListener("click", function () {
        // Let the wa.me link open; just stamp when it was sent.
        var id = a.getAttribute("data-ordsend");
        var o = ordersArr().filter(function (x) { return x.id === id; })[0];
        if (o && !o.sentAt) D.update("orders", id, { sentAt: todayStr() });
      });
    });
    document.querySelectorAll("[data-ordcopy]").forEach(function (b) {
      b.addEventListener("click", function () {
        var o = ordersArr().filter(function (x) { return x.id === b.getAttribute("data-ordcopy"); })[0];
        if (!o) return;
        var text = orderMessage(o);
        function done() { toast("Order copied ✔"); }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text); done(); });
        } else { fallbackCopy(text); done(); }
      });
    });
    document.querySelectorAll("[data-ordrecv]").forEach(function (b) {
      b.addEventListener("click", function () {
        D.update("orders", b.getAttribute("data-ordrecv"), { status: "Received", receivedDate: todayStr() })
          .then(function () { toast("Order received ✔"); render(); });
      });
    });
    document.querySelectorAll("[data-ordreopen]").forEach(function (b) {
      b.addEventListener("click", function () {
        D.update("orders", b.getAttribute("data-ordreopen"), { status: "Pending", receivedDate: "" })
          .then(function () { toast("Order reopened"); render(); });
      });
    });
    document.querySelectorAll("[data-orddel]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.ordDelConfirm = b.getAttribute("data-orddel"); render();
      });
    });
    document.querySelectorAll("[data-orddel2]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.ordDelConfirm = null;
        D.remove("orders", b.getAttribute("data-orddel2"))
          .then(function () { toast("Order deleted"); render(); });
      });
    });
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    } catch (e) {}
  }

  /* ---------------- owner settings / stores ---------------- */
  function settingsView() {
    var d = db();
    var settings = d.settings || {};
    var userOpts = d.users.map(function (u) {
      return '<option value="' + esc(u.email) + '">' + esc(u.email) + " (" + esc(roleLabel(u.role)) + ")</option>";
    }).join("");
    var esSel = (state.esStore && d.stores.some(function (s) { return s.id === state.esStore; }))
      ? state.esStore : (d.stores.length ? d.stores[0].id : null);
    var esStoreRec = d.stores.filter(function (s) { return s.id === esSel; })[0] || {};
    var html = '<div class="view">' +
      '<div class="card"><h3>🏪 Add New Store</h3>' +
      '<label class="flabel">Store Name</label><input class="finput" id="nsName" placeholder="e.g. Ship To Grow">' +
      '<label class="flabel">Manager Gmail</label><input class="finput" id="nsEmail" type="email" placeholder="manager@gmail.com">' +
      '<label class="flabel">Manager WhatsApp (with country code)</label><input class="finput" id="nsWa" placeholder="e.g. 27821234567">' +
      '<label class="flabel">Manager PIN (4–6 digits)</label><input class="finput" id="nsPin" inputmode="numeric" maxlength="6" placeholder="e.g. 5023">' +
      '<label class="flabel">Opening Balance (R)</label><input class="finput" id="nsOpening" type="number" placeholder="Opening balance">' +
      '<div id="nsErr"></div><div class="btn-row"><button class="btn" id="nsCreate">Create Store</button></div></div>' +

      (isOwner() ? '<div class="card"><h3>✏️ Edit Store</h3>' +
      '<label class="flabel">Store</label>' + storePickHtml("esStore", d.stores, esSel) +
      '<label class="flabel">Store Name</label><input class="finput" id="esName" value="' + esc(esStoreRec.name || "") + '">' +
      '<label class="flabel">Manager Gmail</label><input class="finput" id="esEmail" type="email" value="' + esc(esStoreRec.managerEmail || "") + '">' +
      '<label class="flabel">Manager WhatsApp (with country code)</label><input class="finput" id="esWa" value="' + esc(esStoreRec.whatsapp || "") + '">' +
      '<label class="flabel">Opening Balance (R)</label><input class="finput" id="esOpening" type="number" value="' + esc(esStoreRec.opening != null ? esStoreRec.opening : "") + '">' +
      '<div id="esErr"></div><div class="btn-row"><button class="btn" id="esSave">Save Changes</button></div></div>' : "") +

      '<div class="card"><h3>🔑 Set / Reset Login PIN</h3>' +
      '<label class="flabel">Gmail of Manager or Stock Person</label><select class="finput" id="pinUser">' + userOpts + "</select>" +
      '<label class="flabel">New PIN (4–6 digits)</label><input class="finput" id="pinNew" inputmode="numeric" maxlength="6" placeholder="New PIN">' +
      '<div class="btn-row"><button class="btn" id="pinSave">Save PIN</button></div></div>' +

      '<div class="card"><h3>📱 Update Store WhatsApp</h3>' +
      '<label class="flabel">Store</label>' + storePickHtml("waStore", d.stores, d.stores[0].id) +
      '<label class="flabel">WhatsApp Number</label><input class="finput" id="waNum" placeholder="e.g. 27821234567">' +
      '<div class="btn-row"><button class="btn" id="waSave">Save Number</button></div></div>' +

      '<div class="card"><h3>🧰 Stock Person</h3>' +
      '<label class="flabel">Gmail of Stock Person</label><input class="finput" id="spEmail" type="email" value="' + esc(settings.stockEmail || "") + '">' +
      '<label class="flabel">PIN for Stock Person (only if new)</label><input class="finput" id="spPin" inputmode="numeric" maxlength="6" placeholder="e.g. 5022">' +
      '<div class="btn-row"><button class="btn" id="spSave">Save Stock Person</button></div>' +
      '<p class="small mut mt">Current stock login: ' + esc(settings.stockEmail || "—") + "</p></div>" +

      '<div class="card"><h3>🏭 Suppliers &amp; WhatsApp</h3>' +
      '<p class="small mut">Orders are sent to the supplier on WhatsApp — keep these numbers saved. Local numbers (082...) are converted to 27... automatically.</p>' +
      (d.suppliers || []).map(function (s) {
        var nm = catalogueRecordName(s);
        var num = normWhatsApp(s.whatsapp);
        // v20 (owner): a supplier WITH a saved number collapses
        // into the tidy list — name + number + Edit. Only a
        // supplier still missing its number (or the one being
        // edited) shows the open input card, so the page is not
        // one long rush of empty boxes.
        if (num && state.supEdit !== s.id) {
          return '<div class="sup-row"><div class="sup-info"><span class="sup-name">' + esc(nm) + '</span>' +
            '<span class="sup-num">WhatsApp: ' + esc(num) + ' ✔</span></div>' +
            '<div class="sup-edit"><button class="btn secondary small" data-supedit="' + s.id + '" type="button">✏️ Edit</button></div></div>';
        }
        return '<div class="sup-row"><div class="sup-info"><span class="sup-name">' + esc(nm) + '</span>' +
          '<span class="sup-num">' + (num ? "WhatsApp: " + esc(num) + " ✔" : "⚠ WhatsApp number not saved") + "</span></div>" +
          '<div class="sup-edit"><input class="finput" data-supwa="' + s.id + '" inputmode="tel" placeholder="e.g. 0821234567" value="' + esc(s.whatsapp || "") + '">' +
          '<button class="btn secondary small" data-supsave="' + s.id + '" type="button">Save</button>' +
          (state.supEdit === s.id ? '<button class="btn secondary small" data-supcancel="' + s.id + '" type="button">Cancel</button>' : "") + "</div></div>";
      }).join("") +
      '<label class="flabel">Add New Supplier</label>' +
      '<input class="finput" id="supNewName" placeholder="Supplier name">' +
      '<label class="flabel">WhatsApp Number</label>' +
      '<input class="finput" id="supNewWa" inputmode="tel" placeholder="e.g. 0821234567">' +
      '<div id="supErr"></div><div class="btn-row"><button class="btn" id="supAdd">Add Supplier</button></div></div>' +

      '<div class="card"><h3>🏷️ Items &amp; Amazon SKUs</h3>' +
      '<p class="small mut">Har item ka Amazon SKU yahan save karein — Seller Central ki report isi SKU se item ko pehchanti hai. SKU report import ke waqt bhi save ho jata hai.</p>' +
      (isOwner()
        ? '<div class="btn-row"><button class="btn secondary" id="itemsFileBtn" type="button">📥 Load Items File</button></div>' +
          '<input type="file" id="itemsFileInput" accept=".json,application/json" style="display:none">' +
          '<p class="small mut">Owner: ek store ki tayyar Items File (naam + SKU + ASIN + photo + Amazon qty) load karein — pehle preview ayega, phir hi save hoga. Qty us store ke liye item ka opening Amazon baseline ban jati hai.</p>'
        : "") +
      (isOwner()
        ? (state.itemFormOpen
          ? '<div class="item-add-form">' +
            '<label class="flabel">Item Name</label><input class="finput" id="itemNewName" placeholder="e.g. Bath Gloves">' +
            '<label class="flabel">Amazon SKU (optional)</label><input class="finput" id="itemNewSku" placeholder="e.g. G.O-BATH-GLOV">' +
            '<label class="flabel">ASIN (optional)</label><input class="finput" id="itemNewAsin" placeholder="e.g. B0HTJ3BRMC">' +
            '<label class="flabel">Store</label>' + storePickHtml("itemNewStore", d.stores, "ALL", { includeAll: true, allLabel: "All Stores" }) +
            '<div id="itemNewErr"></div>' +
            '<div class="btn-row"><button class="btn" id="itemNewSave" type="button">Save Item</button>' +
            '<button class="btn secondary" id="itemNewCancel" type="button">Cancel</button></div></div>'
          : '<div class="btn-row"><button class="btn secondary" id="itemAddOpen" type="button">＋ Add Item</button></div>' +
            '<p class="small mut">Catalogue sirf yahin se banta hai — Items File se, ya yahan Add Item se. Bill/box/order me likha naam khud catalogue me nahi jata.</p>')
        : "") +
      (d.items || []).map(function (it) {
        var nm = catalogueRecordName(it);
        var thumb = it.image ? itemThumbHtml(nm) : '<span class="if-ph">📦</span>';
        var main = '<div class="sup-row item-sku-row"><div class="item-sku-main">' + thumb +
          '<div class="sup-info"><span class="sup-name">' + esc(nm) + '</span>' +
          '<span class="sup-num">' + (it.sku ? "SKU: " + esc(it.sku) + " ✔" : "⚠ SKU not saved") +
          (it.asin ? " · ASIN: " + esc(it.asin) : "") +
          " · " + (it.storeId ? "🏪 " + esc(storeName(it.storeId)) + " only" : "All stores") + "</span></div></div>";
        // v20: saved items live in this tidy list. The SKU input
        // opens only for the item being edited; the owner can
        // DELETE an item (two-tap confirm) — deleting removes
        // only the catalogue entry, never any bill/box history.
        if (state.itemEdit === it.id) {
          return main +
            '<div class="sup-edit"><input class="finput" data-itemsku="' + it.id + '" placeholder="e.g. G.O-BATH-GLOV" value="' + esc(it.sku || "") + '">' +
            '<button class="btn secondary small" data-itemskusave="' + it.id + '" type="button">Save</button>' +
            '<button class="btn secondary small" data-itemcancel="' + it.id + '" type="button">Cancel</button></div></div>';
        }
        var delBtn = !isOwner() ? ""
          : state.itemDelConfirm === it.id
            ? '<button class="btn red small" data-itemdel2="' + it.id + '" type="button">⚠ Tap again to delete</button>'
            : '<button class="btn red small" data-itemdel="' + it.id + '" type="button">Delete</button>';
        return main +
          '<div class="sup-edit"><button class="btn secondary small" data-itemedit="' + it.id + '" type="button">✏️ Edit SKU</button>' + delBtn + "</div></div>";
      }).join("") + "</div>" +

      '<div class="card"><h3>📊 Data</h3>' +
      '<div class="btn-row"><button class="btn green" id="setExport">⬇ Download / Export (Excel or PDF)</button></div>' +
      (D.mode === "local" ? '<div class="btn-row"><button class="btn red" id="setReset">Reset Demo Data to Seed</button></div>' : "") +
      "</div></div>";
    return html;
  }
  function bindSettings() {
    $("#nsCreate").addEventListener("click", function () {
      var name = $("#nsName").value.trim(), email = $("#nsEmail").value.trim().toLowerCase(),
          wa = $("#nsWa").value.trim(), pin = $("#nsPin").value.trim(),
          opening = parseFloat($("#nsOpening").value);
      if (!name || !email || !/^\d{4,6}$/.test(pin) || isNaN(opening)) {
        $("#nsErr").innerHTML = '<div class="err">Fill every field — PIN must be 4–6 digits.</div>'; return;
      }
      var storeRec;
      D.add("stores", { name: name, managerEmail: email, opening: opening, whatsapp: wa })
        .then(function (s) {
          storeRec = s;
          var existing = db().users.filter(function (u) { return u.email.toLowerCase() === email; })[0];
          if (existing) return D.update("users", existing.id, { role: "manager", storeId: s.id, pin: pin });
          return D.add("users", { email: email, pin: pin, role: "manager", storeId: s.id });
        })
        .then(function () { toast("Store created ✔"); state.view = "home"; render(); });
    });
    bindStorePicker("esStore", function (v) { state.esStore = v; render(); });
    var esSave = $("#esSave");
    if (esSave) esSave.addEventListener("click", function () {
      var sid = pickVal("esStore");
      var name = $("#esName").value.trim(), email = $("#esEmail").value.trim().toLowerCase(),
          wa = $("#esWa").value.trim(), opening = parseFloat($("#esOpening").value);
      if (!sid || !name || !email || isNaN(opening)) {
        $("#esErr").innerHTML = '<div class="err">Fill store name, manager Gmail and a valid opening balance.</div>'; return;
      }
      D.update("stores", sid, { name: name, managerEmail: email, whatsapp: wa, opening: opening })
        .then(function () { toast("Store updated ✔"); render(); });
    });
    $("#pinSave").addEventListener("click", function () {
      var email = $("#pinUser").value, pin = $("#pinNew").value.trim();
      if (!/^\d{4,6}$/.test(pin)) { toast("PIN must be 4–6 digits"); return; }
      var u = db().users.filter(function (x) { return x.email === email; })[0];
      if (!u) { toast("User not found"); return; }
      D.update("users", u.id, { pin: pin }).then(function () { toast("PIN updated for " + email + " ✔"); render(); });
    });
    bindStorePicker("waStore");
    $("#waSave").addEventListener("click", function () {
      D.update("stores", pickVal("waStore"), { whatsapp: $("#waNum").value.trim() })
        .then(function () { toast("WhatsApp number saved ✔"); render(); });
    });
    $("#spSave").addEventListener("click", function () {
      var email = $("#spEmail").value.trim().toLowerCase(), pin = $("#spPin").value.trim();
      if (!email) { toast("Enter the stock person's Gmail"); return; }
      var existing = db().users.filter(function (u) { return u.email.toLowerCase() === email; })[0];
      var job;
      if (existing) job = D.update("users", existing.id, { role: "stock", storeId: null });
      else if (/^\d{4,6}$/.test(pin)) job = D.add("users", { email: email, pin: pin, role: "stock", storeId: null });
      else { toast("New stock person needs a 4–6 digit PIN"); return; }
      job.then(function () { return D.saveSettings({ stockEmail: email }); })
        .then(function () { toast("Stock person saved ✔"); render(); });
    });
    document.querySelectorAll("[data-supsave]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-supsave");
        var inp = document.querySelector('[data-supwa="' + id + '"]');
        var num = normWhatsApp(inp ? inp.value : "");
        if (!num) { toast("Enter a valid WhatsApp number"); return; }
        D.update("suppliers", id, { whatsapp: num }).then(function () {
          state.supEdit = null; // saved → the row joins the tidy list
          toast("Supplier WhatsApp saved ✔"); render();
        });
      });
    });
    document.querySelectorAll("[data-supedit]").forEach(function (b) {
      b.addEventListener("click", function () { state.supEdit = b.getAttribute("data-supedit"); render(); });
    });
    document.querySelectorAll("[data-supcancel]").forEach(function (b) {
      b.addEventListener("click", function () { state.supEdit = null; render(); });
    });
    var supAdd = $("#supAdd");
    if (supAdd) supAdd.addEventListener("click", function () {
      var name = cleanName($("#supNewName").value);
      var num = normWhatsApp($("#supNewWa").value);
      if (!name) { $("#supErr").innerHTML = '<div class="err">Enter the supplier name.</div>'; return; }
      if (supplierRecord(name)) { $("#supErr").innerHTML = '<div class="err">That supplier already exists — just update its number above.</div>'; return; }
      D.add("suppliers", { name: name, whatsapp: num, addedBy: state.user.email })
        .then(function () { toast("Supplier added ✔"); render(); });
    });
    document.querySelectorAll("[data-itemskusave]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-itemskusave");
        var inp = document.querySelector('[data-itemsku="' + id + '"]');
        var sku = inp ? inp.value.trim() : "";
        D.update("items", id, { sku: sku }).then(function () {
          state.itemEdit = null; // saved → back into the tidy list
          toast("Item SKU saved ✔"); render();
        });
      });
    });
    document.querySelectorAll("[data-itemedit]").forEach(function (b) {
      b.addEventListener("click", function () { state.itemEdit = b.getAttribute("data-itemedit"); render(); });
    });
    document.querySelectorAll("[data-itemcancel]").forEach(function (b) {
      b.addEventListener("click", function () { state.itemEdit = null; render(); });
    });
    // Owner-only catalogue delete (two-tap confirm, same pattern
    // as orders/funds): removes ONLY the items record — bills,
    // boxes, flows and stock history keep the name as text.
    document.querySelectorAll("[data-itemdel]").forEach(function (b) {
      b.addEventListener("click", function () { state.itemDelConfirm = b.getAttribute("data-itemdel"); render(); });
    });
    document.querySelectorAll("[data-itemdel2]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-itemdel2");
        state.itemDelConfirm = null;
        D.remove("items", id).then(function () { toast("Item deleted from catalogue ✔"); render(); });
      });
    });
    var itemAddOpen = $("#itemAddOpen");
    if (itemAddOpen) itemAddOpen.addEventListener("click", function () { state.itemFormOpen = true; render(); });
    var itemNewCancel = $("#itemNewCancel");
    if (itemNewCancel) itemNewCancel.addEventListener("click", function () { state.itemFormOpen = false; render(); });
    if (state.itemFormOpen) bindStorePicker("itemNewStore");
    var itemNewSave = $("#itemNewSave");
    if (itemNewSave) itemNewSave.addEventListener("click", function () {
      var name = cleanName($("#itemNewName").value);
      var sku = $("#itemNewSku").value.trim();
      var asin = $("#itemNewAsin").value.trim();
      var sidVal = pickVal("itemNewStore");
      if (!name) { $("#itemNewErr").innerHTML = '<div class="err">Enter the item name.</div>'; return; }
      if (itemRecord(name)) { $("#itemNewErr").innerHTML = '<div class="err">That item already exists in the list below.</div>'; return; }
      D.add("items", { name: name, sku: sku, asin: asin, image: "",
        storeId: (!sidVal || sidVal === "ALL") ? null : sidVal,
        addedBy: state.user.email })
        .then(function () {
          state.itemFormOpen = false; // saved → form collapses, item joins the list
          toast("Item added ✔"); render();
        });
    });
    var ifBtn = $("#itemsFileBtn"), ifInp = $("#itemsFileInput");
    if (ifBtn && ifInp) {
      ifBtn.addEventListener("click", function () { ifInp.click(); });
      ifInp.addEventListener("change", function () {
        var file = ifInp.files && ifInp.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onerror = function () { toast("That file could not be read."); };
        reader.onload = function () {
          var json = null;
          try { json = JSON.parse(String(reader.result || "")); } catch (e) { json = null; }
          var data = normalizeItemsFile(json);
          if (!data || !data.items.length) {
            toast("No usable items in that file — every item needs a name and an SKU.");
            return;
          }
          var sid = storeById(data.storeId) ? data.storeId
            : (db().stores[0] ? db().stores[0].id : data.storeId);
          state.itemsFile = { fileName: file.name, data: data, storeId: sid };
          state.view = "itemsfile";
          render(); window.scrollTo(0, 0);
        };
        reader.readAsText(file);
        ifInp.value = "";
      });
    }
    $("#setExport").addEventListener("click", openExportModal);
    var reset = $("#setReset");
    if (reset) reset.addEventListener("click", function () {
      if (window.GOData._backend.resetToSeed) {
        window.GOData._backend.resetToSeed().then(function () { toast("Demo data reset"); render(); });
      }
    });
  }

  /* ---------------- export / download ----------------
     One flow for every role: pick a store (owner & stock can
     pick any store or All Stores; a manager is locked to their
     own store), tick the sections wanted ("Sab Kuch" = all),
     choose Excel (.xlsx, CSV fallback) or PDF (print view). */
  var EXPORT_SECTIONS = [
    { key: "ledger",    label: "Ledger Summary", sheet: "Ledger" },
    { key: "funds",     label: "Funds",          sheet: "Funds" },
    { key: "purchases", label: "Purchases",      sheet: "Purchases" },
    { key: "transfers", label: "Transfers",      sheet: "Transfers" },
    { key: "dues",      label: "Dues",           sheet: "Dues" },
    { key: "boxes",     label: "Boxes",          sheet: "Boxes" },
    { key: "stock",     label: "Stock",          sheet: "Stock" }
  ];
  function expAllowed(key) {
    // Stock manager only handles boxes & stock — the rest is money data.
    if (isStock()) return key === "boxes" || key === "stock";
    return true;
  }
  function expStores(scope) {
    var d = db();
    return scope === "ALL" ? d.stores : d.stores.filter(function (s) { return s.id === scope; });
  }
  function expInScope(ids, scope) { return scope === "ALL" || ids.indexOf(scope) >= 0; }

  function sectionCount(key, scope) {
    var d = db();
    switch (key) {
      case "ledger": return expStores(scope).length;
      case "funds": return d.funds.filter(function (f) { return expInScope([f.storeId], scope); }).length;
      case "purchases": return d.purchases.filter(function (p) { return expInScope([p.storeId, p.forStoreId], scope); }).length;
      case "transfers": return d.transfers.filter(function (t) { return expInScope([t.fromStoreId, t.toStoreId], scope); }).length;
      case "dues": return d.dues.filter(function (du) { return expInScope([du.debtorStoreId, du.creditorStoreId], scope); }).length;
      case "boxes": return d.boxes.filter(function (b) { return expInScope([b.storeId], scope); }).length;
      case "stock": return expStores(scope).reduce(function (a, s) { return a + D.computeStock(d, s.id).length; }, 0);
    }
    return 0;
  }

  /* Builds [{key, title, sheet, aoa, money:[colIdx]}] for the chosen
     sections, scoped to one store or ALL. aoa[0] is the header row;
     amounts stay numeric (Excel can sum them) and the PDF renderer
     formats the `money` columns with fmtR. Dates use fmtDate. */
  function buildExportData(scope, keys) {
    var d = db();
    function byDate(a, b) {
      return String(a.date || "").localeCompare(String(b.date || "")) ||
        String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
    }
    var out = [];
    EXPORT_SECTIONS.forEach(function (sec) {
      if (keys.indexOf(sec.key) < 0) return;
      var aoa = null, money = [];
      if (sec.key === "ledger") {
        aoa = [["Store", "Manager", "Opening", "Funds Added", "Transfers In", "Transfers Out", "Purchases", "Balance", "Owes", "Gets"]];
        money = [2, 3, 4, 5, 6, 7, 8, 9];
        var tot = [0, 0, 0, 0, 0, 0, 0, 0];
        expStores(scope).forEach(function (s) {
          var st = D.computeStoreStats(d, s.id);
          var row = [s.name, s.managerEmail, st.opening, st.fundsAdded, st.transfersIn, st.transfersOut, st.purchases, st.balance, st.owes, st.gets];
          aoa.push(row);
          row.slice(2).forEach(function (v, i) { tot[i] += +v || 0; });
        });
        if (scope === "ALL") aoa.push(["TOTAL", ""].concat(tot));
      }
      if (sec.key === "funds") {
        var frows = d.funds.filter(function (f) { return expInScope([f.storeId], scope); }).slice().sort(byDate);
        aoa = [["Date", "Store", "Amount", "By"]].concat(frows.map(function (f) {
          return [fmtDate(f.date), storeName(f.storeId), +f.amount || 0, f.byEmail];
        }));
        money = [2];
        aoa.push(["TOTAL", "", frows.reduce(function (a, f) { return a + (+f.amount || 0); }, 0), ""]);
      }
      if (sec.key === "purchases") {
        var prows = d.purchases.filter(function (p) { return expInScope([p.storeId, p.forStoreId], scope); }).slice().sort(byDate);
        var ptotal = 0;
        aoa = [["Date", "Store", "Buyer Email", "Supplier", "Item", "Quantity", "Amount", "Payment Mode", "Receipt Link", "Notes", "Status", "Bill No", "For Store"]];
        prows.forEach(function (p) {
          (p.items || []).forEach(function (it) {
            ptotal += +it.amount || 0;
            aoa.push([fmtDate(p.date), storeName(p.storeId), p.buyerEmail, p.supplier, it.name, it.qty, +it.amount || 0,
              p.paymentMode, p.receiptPhoto ? "(photo in app)" : "", p.notes || "", p.status, p.billNo, storeName(p.forStoreId)]);
          });
        });
        money = [6];
        aoa.push(["TOTAL", "", "", "", "", "", ptotal, "", "", "", "", "", ""]);
      }
      if (sec.key === "transfers") {
        var trows = d.transfers.filter(function (t) { return expInScope([t.fromStoreId, t.toStoreId], scope); }).slice().sort(byDate);
        aoa = [["Date", "From Store", "To Store", "Amount", "Requested By", "Status", "Decided By"]].concat(trows.map(function (t) {
          return [fmtDate(t.date), storeName(t.fromStoreId), storeName(t.toStoreId), +t.amount || 0, t.requestedBy, t.status, t.decidedBy || ""];
        }));
        money = [3];
        aoa.push(["TOTAL", "", "", trows.reduce(function (a, t) { return a + (+t.amount || 0); }, 0), "", "", ""]);
      }
      if (sec.key === "dues") {
        var drows = d.dues.filter(function (du) { return expInScope([du.debtorStoreId, du.creditorStoreId], scope); }).slice().sort(byDate);
        var dTaken = 0, dReturned = 0, dRemaining = 0;
        aoa = [["Date", "Payer Store (Gets)", "Owed By Store (Owes)", "Taken (Liye)", "Returned (Wapis)", "Remaining (Baqi)", "Status", "Settled Date", "Created By"]].concat(drows.map(function (du) {
          var paid = +du.paidAmount || 0, rem = Math.max(0, (+du.amount || 0) - paid);
          dTaken += +du.amount || 0; dReturned += paid; dRemaining += rem;
          return [fmtDate(du.date), storeName(du.creditorStoreId), storeName(du.debtorStoreId), +du.amount || 0, paid, rem, dueStatusLabel(du),
            du.settledDate ? fmtDate(du.settledDate) : "", du.createdBy || ""];
        }));
        money = [3, 4, 5];
        aoa.push(["TOTAL", "", "", dTaken, dReturned, dRemaining, "", "", ""]);
      }
      if (sec.key === "boxes") {
        var brows = d.boxes.filter(function (b) { return expInScope([b.storeId], scope); }).slice().sort(byDate);
        var flowMap = {}, flowCourierMap = {};
        (d.flows || []).forEach(function (f) {
          flowMap[f.id] = flowLabel(f);
          // Stock exports must not leak courier prices either.
          flowCourierMap[f.id] = canSeeCourier() && flowCourier(f) > 0 ? flowCourier(f) : "";
        });
        aoa = [["Date", "Box No", "Store", "Weight KG", "Length", "Width", "Height", "Items", "Packed By", "Flow", "Courier"]].concat(brows.map(function (b) {
          return [fmtDate(b.date), boxDisplayNo(b), storeName(b.storeId), b.weightKg, b.length, b.width, b.height, boxItemsText(b), b.packedBy,
            b.flowId ? (flowMap[b.flowId] || "") : "",
            b.flowId ? (flowCourierMap[b.flowId] || "") : ""];
        }));
        money = [10];
      }
      if (sec.key === "stock") {
        aoa = [["Store", "Item", "Received", "Sold", "Left", "Avg Rate", "Stock Value"]];
        expStores(scope).forEach(function (s) {
          stockDetail(s.id).forEach(function (r) {
            aoa.push([s.name, r.name, r.inQty, r.flowQty, r.left,
              Math.round(r.avgRate * 100) / 100, Math.round(r.stockValue * 100) / 100]);
          });
        });
        money = [5, 6];
      }
      out.push({ key: sec.key, title: sec.label, sheet: sec.sheet, aoa: aoa, money: money });
    });
    return out;
  }

  /* ---------------- export modal ---------------- */
  function openExportModal() {
    var sel = {};
    EXPORT_SECTIONS.forEach(function (s) { sel[s.key] = expAllowed(s.key); });
    state.exp = {
      storeId: (isOwner() || isStock()) ? "ALL" : myStoreId(),
      format: "xlsx",
      sel: sel
    };
    state.exportOpen = true;
    render();
  }
  function closeExportModal() {
    state.exportOpen = false; state.exp = null; render();
  }
  function exportModalHtml() {
    var exp = state.exp, d = db();
    var storePart;
    if (isOwner() || isStock()) {
      storePart = '<label class="flabel">Store</label>' +
        storePickHtml("expStore", d.stores, exp.storeId, { includeAll: true, allLabel: "🌍 All Stores" });
    } else {
      storePart = '<label class="flabel">Store</label><input class="finput" value="' + esc(storeName(myStoreId())) + '" disabled>';
    }
    var checks = EXPORT_SECTIONS.map(function (s) {
      var allowed = expAllowed(s.key);
      var cnt = allowed ? sectionCount(s.key, exp.storeId) : 0;
      return '<label class="exp-check' + (allowed ? "" : " off") + '">' +
        '<input type="checkbox" data-expsec="' + s.key + '"' + (allowed && exp.sel[s.key] ? " checked" : "") + (allowed ? "" : " disabled") + ">" +
        "<span>" + esc(s.label) + "</span>" +
        '<span class="cnt">' + (allowed ? cnt + (cnt === 1 ? " record" : " records") : "not available") + "</span></label>";
    }).join("");
    return '<div class="modal-overlay" id="expOverlay"><div class="modal-card">' +
      '<div class="modal-head"><h3>⬇ Download / Export</h3>' +
      '<button class="modal-x" id="expClose" aria-label="Close">✕</button></div>' +
      '<p class="small mut">Pick a store, tick the sections you want, choose a format — done.</p>' +
      storePart +
      '<label class="flabel">Sections</label>' +
      '<label class="exp-check all"><input type="checkbox" id="expAll"><span><b>Sab Kuch (Everything)</b></span></label>' +
      checks +
      '<label class="flabel">Format</label>' +
      '<div class="toggle" id="expFmt">' +
        '<button data-fmt="xlsx" class="' + (exp.format === "xlsx" ? "on" : "") + '">📊 Excel (.xlsx)</button>' +
        '<button data-fmt="pdf" class="' + (exp.format === "pdf" ? "on" : "") + '">📄 PDF (print)</button></div>' +
      '<div id="expErr"></div>' +
      '<div class="btn-row"><button class="btn" id="expGo">⬇ Download</button>' +
      '<button class="btn secondary" id="expCancel">Cancel</button></div>' +
      "</div></div>";
  }
  function syncExpMaster() {
    var all = true, any = false;
    document.querySelectorAll("[data-expsec]").forEach(function (b) {
      if (b.disabled) return;
      if (b.checked) any = true; else all = false;
    });
    var m = $("#expAll");
    if (m) { m.checked = all && any; m.indeterminate = any && !all; }
  }
  function bindExportModal() {
    var overlay = $("#expOverlay");
    if (!overlay) return;
    $("#expClose").addEventListener("click", closeExportModal);
    $("#expCancel").addEventListener("click", closeExportModal);
    overlay.addEventListener("click", function (e) { if (e.target === overlay) closeExportModal(); });
    bindStorePicker("expStore", function (v) {
      document.querySelectorAll("[data-expsec]").forEach(function (b) {
        state.exp.sel[b.getAttribute("data-expsec")] = b.checked;
      });
      state.exp.storeId = v;
      render(); // refresh record counts for the newly chosen store
    });
    document.querySelectorAll("[data-expsec]").forEach(function (b) {
      b.addEventListener("change", function () {
        state.exp.sel[b.getAttribute("data-expsec")] = b.checked;
        syncExpMaster();
      });
    });
    var master = $("#expAll");
    if (master) master.addEventListener("change", function () {
      document.querySelectorAll("[data-expsec]").forEach(function (b) {
        if (b.disabled) return;
        b.checked = master.checked;
        state.exp.sel[b.getAttribute("data-expsec")] = master.checked;
      });
    });
    document.querySelectorAll("#expFmt [data-fmt]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.exp.format = b.getAttribute("data-fmt");
        document.querySelectorAll("#expFmt [data-fmt]").forEach(function (x) {
          x.classList.toggle("on", x === b);
        });
      });
    });
    syncExpMaster();
    $("#expGo").addEventListener("click", function () {
      var scope = (isOwner() || isStock()) ? state.exp.storeId : myStoreId();
      var keys = EXPORT_SECTIONS.filter(function (s) {
        return expAllowed(s.key) && state.exp.sel[s.key];
      }).map(function (s) { return s.key; });
      if (!keys.length) {
        $("#expErr").innerHTML = '<div class="err">Please tick at least one section.</div>';
        return;
      }
      var sections = buildExportData(scope, keys);
      if (state.exp.format === "pdf") {
        var el = document.getElementById("printReport");
        if (!el) { el = document.createElement("div"); el.id = "printReport"; document.body.appendChild(el); }
        el.innerHTML = reportHtml(sections, scope);
        closeExportModal();
        setTimeout(function () { window.print(); }, 150);
      } else {
        downloadExcel(sections, scope);
        closeExportModal();
      }
    });
  }

  /* ---------------- export: Excel / CSV ----------------
     Preferred path: ExcelJS (lazy-loaded from CDN) so the sheet
     is properly styled — title rows, BOLD white-on-purple header,
     bordered cells, "R 1,234" money format, BOLD totals, frozen
     header and auto-filter. If ExcelJS can't load, fall back to
     the plain SheetJS export, then to CSV — export never breaks. */
  function exportFileBase(scope) {
    var label = scope === "ALL" ? "All_Stores" : storeName(scope).replace(/[^\w]+/g, "_");
    return "GrandOps_" + label + "_" + todayStr();
  }
  function saveBlob(blob, filename) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  var _excelJsPromise = null;
  function loadExcelJS() {
    if (typeof ExcelJS !== "undefined") return Promise.resolve(true);
    if (_excelJsPromise) return _excelJsPromise;
    var urls = [
      "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js",
      "https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js"
    ];
    _excelJsPromise = urls.reduce(function (chain, url) {
      return chain.then(function (ok) {
        if (ok) return true;
        return new Promise(function (resolve) {
          var s = document.createElement("script");
          var done = false;
          var timer = setTimeout(function () { if (!done) { done = true; resolve(false); } }, 10000);
          s.src = url;
          s.onload = function () { if (!done) { done = true; clearTimeout(timer); resolve(typeof ExcelJS !== "undefined"); } };
          s.onerror = function () { if (!done) { done = true; clearTimeout(timer); resolve(false); } };
          document.head.appendChild(s);
        });
      });
    }, Promise.resolve(false)).then(function (ok) {
      if (!ok) _excelJsPromise = null; // allow a retry on the next export
      return ok;
    });
    return _excelJsPromise;
  }
  function colLetter(n) { // 1 -> A, 27 -> AA
    var s = "";
    while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }
  /* Builds a styled ExcelJS Workbook from buildExportData() output.
     Layout per sheet: row 1 title (merged), row 2 generated line,
     row 3 header, data from row 4. Returns the Workbook. */
  function buildExcelWorkbook(sections, scope) {
    var scopeLabel = scope === "ALL" ? "All Stores" : storeName(scope);
    var byLine = state.user ? (" · By " + state.user.email + " (" + roleLabel(state.user.role) + ")") : "";
    var PURPLE = "FF4C1D95", LIGHT = "FFF5F3FF", GREYLINE = "FFD9D9D9";
    var thin = { style: "thin", color: { argb: GREYLINE } };
    var cellBorder = { top: thin, left: thin, bottom: thin, right: thin };
    var wb = new ExcelJS.Workbook();
    wb.creator = "Grand Operation";
    wb.created = new Date();
    sections.forEach(function (s) {
      var ws = wb.addWorksheet(s.sheet.slice(0, 31));
      var headers = s.aoa[0] || [];
      var ncols = Math.max(headers.length, 1);
      var lastCol = colLetter(ncols);
      // Title + generated line
      ws.mergeCells("A1:" + lastCol + "1");
      var t = ws.getCell("A1");
      t.value = "GRAND OPERATION — " + s.title + " · " + scopeLabel;
      t.font = { name: "Calibri", size: 14, bold: true, color: { argb: PURPLE } };
      t.alignment = { vertical: "middle" };
      ws.getRow(1).height = 24;
      ws.mergeCells("A2:" + lastCol + "2");
      var g = ws.getCell("A2");
      g.value = "Generated: " + fmtDate(todayStr()) + byLine;
      g.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF666666" } };
      g.alignment = { vertical: "middle" };
      ws.getRow(2).height = 16;
      // Header row (row 3): BOLD white on purple
      var hr = ws.getRow(3);
      headers.forEach(function (h, i) {
        var c = hr.getCell(i + 1);
        c.value = h;
        c.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PURPLE } };
        c.alignment = { vertical: "center", wrapText: true };
        c.border = cellBorder;
      });
      hr.height = 20;
      // Data rows (from row 4)
      var dataRows = s.aoa.slice(1);
      if (!dataRows.length) {
        var nc = ws.getCell("A4");
        nc.value = "No records.";
        nc.font = { name: "Calibri", size: 11, italic: true, color: { argb: "FF888888" } };
        dataRows = [];
      }
      dataRows.forEach(function (row, r) {
        var xr = ws.getRow(4 + r);
        var isTotal = row[0] === "TOTAL";
        for (var i = 0; i < ncols; i++) {
          var c = xr.getCell(i + 1);
          var v = row[i];
          c.value = (v === undefined ? null : v);
          c.font = { name: "Calibri", size: 11, bold: !!isTotal };
          if (typeof v === "number" && s.money.indexOf(i) >= 0) {
            c.numFmt = '"R" #,##0.##';
            c.alignment = { horizontal: "right", vertical: "top" };
          } else if (typeof v === "number") {
            c.alignment = { horizontal: "right", vertical: "top" };
          } else {
            c.alignment = { vertical: "top", wrapText: true };
          }
          if (isTotal) {
            c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: LIGHT } };
            c.border = {
              top: { style: "medium", color: { argb: PURPLE } },
              left: thin, right: thin,
              bottom: { style: "double", color: { argb: PURPLE } }
            };
          } else {
            c.border = cellBorder;
          }
        }
      });
      // Column widths from content (clamped so nothing is cramped or huge)
      for (var ci = 0; ci < ncols; ci++) {
        var maxLen = String(headers[ci] || "").length;
        dataRows.forEach(function (row) {
          var v = row[ci];
          if (v == null) return;
          var len = (typeof v === "number")
            ? String(Math.round(v)).length + (s.money.indexOf(ci) >= 0 ? 4 : 1)
            : String(v).length;
          if (len > maxLen) maxLen = len;
        });
        ws.getColumn(ci + 1).width = Math.min(42, Math.max(11, maxLen + 2));
      }
      // Freeze title + header, filter on the header row
      ws.views = [{ state: "frozen", ySplit: 3, topLeftCell: "A4", activeCell: "A4" }];
      if (headers.length) ws.autoFilter = "A3:" + lastCol + "3";
      ws.pageSetup = { orientation: "landscape", fitToWidth: 1, fitToHeight: 0, fitToPage: true };
    });
    return wb;
  }
  function downloadExcelPlain(sections, fname) {
    if (typeof XLSX !== "undefined") {
      var wb = XLSX.utils.book_new();
      sections.forEach(function (s) {
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.aoa), s.sheet.slice(0, 31));
      });
      XLSX.writeFile(wb, fname + ".xlsx");
      toast("Excel downloaded ✔");
    } else {
      // CSV fallback (opens fine in Excel)
      var csv = sections.map(function (s) {
        return "=== " + s.sheet + " ===\n" + s.aoa.map(function (row) {
          return row.map(function (c) {
            c = String(c == null ? "" : c);
            return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
          }).join(",");
        }).join("\n");
      }).join("\n\n");
      saveBlob(new Blob([csv], { type: "text/csv" }), fname + ".csv");
      toast("Downloaded as CSV (Excel-compatible)");
    }
  }
  function downloadExcel(sections, scope) {
    var fname = exportFileBase(scope);
    loadExcelJS().then(function (ok) {
      if (!ok) { downloadExcelPlain(sections, fname); return; }
      var wb;
      try { wb = buildExcelWorkbook(sections, scope); }
      catch (e) { downloadExcelPlain(sections, fname); return; }
      wb.xlsx.writeBuffer().then(function (buf) {
        saveBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), fname + ".xlsx");
        toast("Excel downloaded ✔");
      }).catch(function () { downloadExcelPlain(sections, fname); });
    }).catch(function () { downloadExcelPlain(sections, fname); });
  }

  /* ---------------- export: PDF (printable report) ---------------- */
  function reportHtml(sections, scope) {
    var scopeLabel = scope === "ALL" ? "All Stores" : storeName(scope);
    var byLine = state.user ? esc(state.user.email) + " (" + roleLabel(state.user.role) + ")" : "—";
    var html = '<div class="rep">' +
      '<div class="rep-head">' +
        '<div class="rep-band"><div class="rep-title">GRAND OPERATION</div>' +
        '<div class="rep-sub">Ship 2 Grow · Export Report</div></div>' +
        '<div class="rep-meta">' +
          '<div><span>Store</span><b>' + esc(scopeLabel) + "</b></div>" +
          '<div><span>Generated</span><b>' + fmtDate(todayStr()) + "</b></div>" +
          '<div><span>Exported by</span><b>' + byLine + "</b></div>" +
          '<div><span>Sections</span><b>' + sections.length + "</b></div>" +
        "</div>" +
      "</div>";
    sections.forEach(function (s) {
      var dataRows = s.aoa.slice(1);
      var recCount = dataRows.filter(function (r) { return r[0] !== "TOTAL"; }).length;
      html += '<div class="rep-sec"><h4 class="rep-h">' + esc(s.title) +
        ' <span class="rep-cnt">' + recCount + (recCount === 1 ? " record" : " records") + "</span></h4>";
      if (!dataRows.length) { html += '<p class="rep-empty">No records.</p></div>'; return; }
      html += '<table class="rep-table"><thead><tr>' +
        s.aoa[0].map(function (h, i) {
          return '<th' + (s.money.indexOf(i) >= 0 ? ' class="num"' : "") + ">" + esc(h) + "</th>";
        }).join("") +
        "</tr></thead><tbody>";
      dataRows.forEach(function (row) {
        html += "<tr" + (row[0] === "TOTAL" ? ' class="rep-total"' : "") + ">" + row.map(function (c, i) {
          var isMoney = typeof c === "number" && s.money.indexOf(i) >= 0;
          var v = isMoney ? fmtR(c) : c;
          return '<td' + (isMoney || typeof c === "number" ? ' class="num"' : "") + ">" + esc(v == null ? "" : v) + "</td>";
        }).join("") + "</tr>";
      });
      html += "</tbody></table></div>";
    });
    html += '<div class="rep-foot">Grand Operation · Ship 2 Grow — generated from the Grand Operation app · ' +
      fmtDate(todayStr()) + "</div></div>";
    return html;
  }

  /* Test/debug hook: lets the jsdom harness exercise the export
     builders directly (not used by the app UI). */
  window.GOExport = {
    buildExportData: buildExportData,
    buildExcelWorkbook: buildExcelWorkbook,
    reportHtml: reportHtml,
    EXPORT_SECTIONS: EXPORT_SECTIONS,
    // The photo attach flow (FileReader + canvas) cannot run under
    // jsdom, so the harness drives these directly instead.
    applyItemImage: applyItemImage,
    orderMessage: orderMessage,
    normWhatsApp: normWhatsApp,
    itemImage: itemImage,
    stockDetail: stockDetail,
    supplierPurchases: supplierPurchases,
    // Amazon stage: the import file-picker flow cannot run under
    // jsdom, so the harness drives parse → preview → apply here.
    amzStockDetail: amzStockDetail,
    parseAmzReport: parseAmzReport,
    analyzeAmzImport: analyzeAmzImport,
    applyAmzImport: applyAmzImport,
    itemSku: itemSku,
    // Items File: the .json file-picker cannot run under jsdom,
    // so the harness drives normalize → preview → apply here.
    normalizeItemsFile: normalizeItemsFile,
    analyzeItemsFile: analyzeItemsFile,
    applyItemsFile: applyItemsFile,
    itemBySku: itemBySku,
    ensureItemCatalogue: ensureItemCatalogue,
    itemNames: itemNames
  };

  /* Item-line photo controls work by delegation: the 📷 buttons
     and catalogue thumbnails are re-created on every render, so
     one document-level listener handles them all. */
  function bindItemMediaDelegation() {
    document.addEventListener("click", function (e) {
      var el = e.target;
      if (!el || !el.closest) return;
      var pick = el.closest("[data-imgpick]");
      if (pick) {
        var parts = pick.getAttribute("data-imgpick").split(":");
        state.imgPick = { form: parts[0], index: +parts[1] };
        var inputId = { bill: "biImgCam", box: "bxImgCam", order: "odImgCam" }[parts[0]];
        var inp = inputId ? document.getElementById(inputId) : null;
        if (inp) inp.click();
        return;
      }
      var th = el.closest("[data-itemthumb]");
      if (th) {
        var url = itemImage(th.getAttribute("data-itemthumb"));
        if (url) openLightbox(url);
      }
    });
  }

  /* ---------------- boot ---------------- */
  function boot() {
    bindItemMediaDelegation();
    D.init().then(function () {
      restoreSession();
      render();
      if ("serviceWorker" in navigator) { /* registered in index.html */ }
      window.addEventListener("online", function () { D.flushQueue(); });
    }).catch(function (err) {
      document.getElementById("app").innerHTML =
        '<div class="login-wrap"><div class="login-card"><div class="logo">Grand Operation</div>' +
        '<p class="hint">Something went wrong while starting the app:<br>' + esc(err && err.message) + "</p></div></div>";
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
