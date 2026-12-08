/* ============================================================
   Grand Operation — data layer
   ------------------------------------------------------------
   All data access in the app goes through window.GOData.
   Two backends, chosen automatically at startup:

   • DEMO / LOCAL MODE  — when firebase-config.js still has
     placeholder values. Everything is stored in localStorage
     and seeded with the real Ship 2 Grow data. Fully testable
     with no backend.

   • FIREBASE MODE — when real config values are present.
     Uses Cloud Firestore (compat SDK loaded by index.html).
     Writes that fail (e.g. offline) are queued in localStorage
     and flushed automatically when the connection returns.

   To swap in a different backend later, implement the same
   five methods (all/add/update/remove/settings) and assign
   them in GOData._backend.
   ============================================================ */
(function (global) {
  "use strict";

  var LS_DB_KEY = "grandops_db_v1";
  var LS_QUEUE_KEY = "grandops_write_queue_v1";

  function uid(prefix) {
    return (prefix || "id") + "_" + Date.now().toString(36) +
      Math.random().toString(36).slice(2, 8);
  }
  function nowISO() { return new Date().toISOString(); }
  function cleanCatalogueName(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  }
  // The item catalogue is a de-duplicated master list of names.
  // Seed/migration order is stable: purchase items first, then the
  // contents of packed boxes, with case-insensitive de-duplication.
  function buildItemCatalogue(purchases, boxes) {
    var seen = {}, out = [];
    function push(rawName) {
      var name = cleanCatalogueName(rawName);
      var key = name.toLowerCase();
      if (!name || seen[key]) return;
      seen[key] = true;
      out.push({ id: "item_" + (out.length + 1), name: name, addedBy: "officecentral786@gmail.com", image: "", sku: "", asin: "", storeId: null });
    }
    (purchases || []).forEach(function (p) {
      (p.items || []).forEach(function (it) { push(typeof it === "string" ? it : it && it.name); });
    });
    (boxes || []).forEach(function (b) {
      parseBoxItems(b && b.items).forEach(function (it) { push(it.name); });
    });
    return out;
  }
  function mergeItemCatalogue(db) {
    var changed = false;
    if (!db) return false;
    if (!Array.isArray(db.items)) { db.items = []; changed = true; }
    var seen = {};
    db.items.forEach(function (rec) {
      var name = cleanCatalogueName(typeof rec === "string" ? rec : rec && rec.name);
      if (name) seen[name.toLowerCase()] = true;
    });
    buildItemCatalogue(db.purchases || [], db.boxes || []).forEach(function (rec) {
      var key = rec.name.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      db.items.push({ id: uid("item"), name: rec.name, addedBy: rec.addedBy, image: "", sku: "", asin: "", storeId: null });
      changed = true;
    });
    return changed;
  }

  /* ------------------------- SEED DATA ------------------------- */
  function seedData() {
    var users = [
      { id: "u_owner",   email: "officecentral786@gmail.com", pin: "5015", role: "owner",   storeId: null },
      { id: "u_shoaib",  email: "shoaibwattu3452@gmail.com",  pin: "5016", role: "manager", storeId: "s_go" },
      { id: "u_yasir",   email: "yasiramzon786@gmail.com",    pin: "5017", role: "manager", storeId: "s_tg" },
      { id: "u_jawaddbn",email: "jawadamazondbn@gmail.com",   pin: "5018", role: "manager", storeId: "s_amz" },
      { id: "u_jawad93", email: "jawad.awais1993@gmail.com",  pin: "5019", role: "manager", storeId: "s_snf" },
      { id: "u_jawad786",email: "jawad.awais786@gmail.com",   pin: "5020", role: "manager", storeId: "s_jna" },
      { id: "u_meh",     email: "mehamazon786@gmail.com",     pin: "5021", role: "manager", storeId: "s_apex" },
      { id: "u_bula",    email: "bula16022008@gmail.com",     pin: "5022", role: "stock",   storeId: null }
    ];
    var stores = [
      { id: "s_go",   name: "G.O / Ship 2 Grow",   managerEmail: "shoaibwattu3452@gmail.com", opening: 2570,  whatsapp: "923334623983" },
      { id: "s_tg",   name: "T.G / A AND ZON",     managerEmail: "yasiramzon786@gmail.com",   opening: 3303,  whatsapp: "27638811440" },
      { id: "s_amz",  name: "AMZ CLICK",           managerEmail: "jawadamazondbn@gmail.com",  opening: 19349, whatsapp: "27638811440" },
      { id: "s_snf",  name: "SNF TRADING",         managerEmail: "jawad.awais1993@gmail.com", opening: 36409, whatsapp: "27815629372" },
      { id: "s_jna",  name: "J N A",               managerEmail: "jawad.awais786@gmail.com",  opening: 482,   whatsapp: "27815629372" },
      { id: "s_apex", name: "APEX CART VENTURE",   managerEmail: "mehamazon786@gmail.com",    opening: 17794, whatsapp: "27815629372" }
    ];
    var suppliers = ["A2 - Johannesburg", "Bella Jhb", "B9 Kzn", "Amy", "Kelly",
      "B2 kzn Pillows", "F01 Jhb", "Passion Kzn mops", "Ztoo & Lin", "Forever FA", "Istar"
    ].map(function (name, i) {
      return { id: "sup_" + (i + 1), name: name, addedBy: "officecentral786@gmail.com", whatsapp: "" };
    });
    var funds = [
      { id: "f_seed1", date: "2026-12-07", storeId: "s_tg", amount: 2757,
        byEmail: "officecentral786@gmail.com", createdAt: "2026-12-07T10:54:05.000Z" }
    ];
    var purchases = [
      { id: "p_seed1", date: "2026-12-07", storeId: "s_go", forStoreId: "s_go",
        buyerEmail: "shoaibwattu3452@gmail.com", supplier: "A2 - Johannesburg",
        items: [{ name: "Abc", qty: 80, amount: 840 }], total: 840,
        paymentMode: "Cash", receiptPhoto: "", notes: "", status: "In Stock",
        billNo: "BILL-261207-214947", clientId: "c179667297874415585-0",
        createdAt: "2026-12-07T21:49:47.000Z" }
    ];
    function box(id, date, boxNo, weight, L, W, H, items) {
      return { id: id, date: date, boxNo: boxNo, storeId: "s_go", weightKg: weight,
        length: L, width: W, height: H, items: items,
        packedBy: "bula16022008@gmail.com", createdAt: date + "T16:00:00.000Z" };
    }
    var boxes = [
      box("b_1",  "2026-11-24", "B1-3", 21,   55, 47, 50, "13pc Cookware set X10"),
      box("b_2",  "2026-11-24", "B4",   15,   65, 40, 52, "Food Processor x80"),
      box("b_3",  "2026-11-24", "B5",   25.5, 55, 42, 56, "Pink Tablet x48\nBlue Tablet x48"),
      box("b_4",  "2026-11-24", "",     18,   52, 44, 48, "Mini Blender x60"),
      box("b_5",  "2026-11-24", "",     20,   60, 38, 40, "Laptop Table x10"),
      box("b_6",  "2026-11-24", "B10",  13.7, 50, 40, 55, "Hairdryer Brush x29"),
      box("b_7",  "2026-11-24", "B11",  7.6,  85, 45, 20, "Hairdryer Brush x14"),
      box("b_8",  "2026-11-24", "B12",  3.8,  85, 45, 20, "Hairdryer Brush x7"),
      box("b_9",  "2026-11-24", "B13",  3.4,  35, 20, 25, "Astronaut Projector x13"),
      box("b_10", "2026-11-24", "B1-3", 23,   35, 24, 39, "46pc Socket x24")
    ];
    var items = buildItemCatalogue(purchases, boxes);
    return {
      users: users, stores: stores, suppliers: suppliers, items: items, funds: funds,
      purchases: purchases, transfers: [], requests: [], dues: [], boxes: boxes,
      flows: [], orders: [], sales: [],
      amzSales: [], amzSnapshots: [], amzStock: [],
      settings: { stockEmail: "bula16022008@gmail.com", amzPrefixes: {} }
    };
  }

  /* ------------------- PURE BUSINESS LOGIC ------------------- */
  // Balance = Opening + Funds + TransfersIn − TransfersOut − Purchases(paid)
  // Owes/Gets come from unsettled dues.
  function computeStoreStats(db, storeId) {
    var store = db.stores.filter(function (s) { return s.id === storeId; })[0];
    if (!store) return null;
    var fundsAdded = 0, purchasesTotal = 0, transfersIn = 0, transfersOut = 0;
    db.funds.forEach(function (f) { if (f.storeId === storeId) fundsAdded += +f.amount || 0; });
    db.purchases.forEach(function (p) { if (p.storeId === storeId) purchasesTotal += +p.total || 0; });
    db.transfers.forEach(function (t) {
      if (t.status !== "Approved") return;
      if (t.toStoreId === storeId) transfersIn += +t.amount || 0;
      if (t.fromStoreId === storeId) transfersOut += +t.amount || 0;
    });
    var owes = 0, gets = 0;
    db.dues.forEach(function (d) {
      if (d.status === "Settled") return;
      // Owes/Gets track what is still outstanding: amount taken
      // minus what has already been returned (paidAmount).
      var rem = (+d.amount || 0) - (+d.paidAmount || 0);
      if (rem <= 0) return;
      if (d.debtorStoreId === storeId) owes += rem;
      if (d.creditorStoreId === storeId) gets += rem;
    });
    return {
      store: store, opening: +store.opening || 0,
      fundsAdded: fundsAdded, purchases: purchasesTotal,
      transfersIn: transfersIn, transfersOut: transfersOut,
      balance: (+store.opening || 0) + fundsAdded + transfersIn - transfersOut - purchasesTotal,
      owes: owes, gets: gets
    };
  }

  // Parse box items. New boxes store an array of {name, qty} plus
  // an itemsText rendering; older boxes store the text itself.
  // Both shapes (and a mixture inside an array) are accepted here.
  function parseBoxItems(items) {
    if (Array.isArray(items)) {
      var parsed = [];
      items.forEach(function (it) {
        if (it && typeof it === "object") {
          var name = cleanCatalogueName(it.name);
          if (name) parsed.push({ name: name, qty: parseFloat(it.qty) || 0 });
        } else {
          parsed = parsed.concat(parseBoxItems(String(it || "")));
        }
      });
      return parsed;
    }
    if (items && typeof items === "object") {
      if (items.itemsText) return parseBoxItems(items.itemsText);
      if (items.items) return parseBoxItems(items.items);
      return [];
    }
    var out = [];
    String(items || "").split(/\n|,/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var m = line.match(/^(.*?)[\s]*[xX×]\s*(\d+(?:\.\d+)?)\s*$/);
      if (m) out.push({ name: m[1].trim(), qty: parseFloat(m[2]) });
      else out.push({ name: line, qty: 1 });
    });
    return out;
  }

  // Stock per store: In = purchases bought FOR the store,
  // Out = quantities packed into that store's boxes, Sold =
  // quantities recorded as sales. Left = In − Out − Sold.
  function computeStock(db, storeId) {
    var map = {};
    function row(name) {
      if (!map[name]) map[name] = { name: name, inQty: 0, outQty: 0, soldQty: 0, left: 0 };
      return map[name];
    }
    db.purchases.forEach(function (p) {
      if (p.forStoreId !== storeId) return;
      (p.items || []).forEach(function (it) { row(it.name).inQty += +it.qty || 0; });
    });
    db.boxes.forEach(function (b) {
      if (b.storeId !== storeId) return;
      parseBoxItems(b.items).forEach(function (it) { row(it.name).outQty += +it.qty || 0; });
    });
    (db.sales || []).forEach(function (s) {
      if (s.storeId !== storeId) return;
      row(s.itemName).soldQty += +s.qty || 0;
    });
    return Object.keys(map).sort().map(function (k) {
      var r = map[k]; r.left = r.inQty - r.outQty - r.soldQty; return r;
    });
  }

  /* ---------------- AMAZON (FBA) STOCK ----------------
     Stock's second stage: once a completed waybill/flow is
     marked "Sent to Amazon" (flow.amazonSentAt), the items in
     its boxes count as RECEIVED AT AMAZON for each box's store.
     Amazon Left = Received − manual Amazon sales (amzSales)
     − report-derived sales (amzStock.soldReport). The derived
     figure comes from reconciling Seller Central inventory
     snapshots against what the app expected to be left. */
  // Map of itemName -> qty received at Amazon for one store.
  function amzReceived(db, storeId) {
    var sentFlowIds = {};
    (db.flows || []).forEach(function (f) {
      if (f.status === "done" && f.amazonSentAt) sentFlowIds[f.id] = true;
    });
    var map = {};
    (db.boxes || []).forEach(function (b) {
      if (!b.flowId || !sentFlowIds[b.flowId]) return;
      if (b.storeId !== storeId) return;
      parseBoxItems(b.items).forEach(function (it) {
        map[it.name] = (map[it.name] || 0) + (+it.qty || 0);
      });
    });
    return map;
  }
  /* Reconcile one snapshot row. Amazon says `snapLeft` units are
     fulfillable right now; the app expected
     received − soldManual − soldReportSoFar to be left. Any
     shortfall must have sold on Amazon since the last snapshot:
       derived      = max(0, received − soldManual − snapLeft)
       soldReport'  = max(soldReportSoFar, derived)   (never goes down)
       delta        = soldReport' − soldReportSoFar  (newly seen sales)
     Because `received` is the all-time dispatched total, stock
     dispatched between snapshots is handled automatically. If a
     snapshot shows MORE than expected (returns, found stock),
     soldReport stays put and the displayed Left simply follows
     the formula — see computeAmzStock in app.js. */
  function amzReconcile(soldReportSoFar, received, soldManual, snapLeft) {
    var prev = +soldReportSoFar || 0;
    var derived = Math.max(0, (+received || 0) - (+soldManual || 0) - (+snapLeft || 0));
    var next = Math.max(prev, derived);
    return { soldReport: next, delta: next - prev };
  }

  function makeBillNo(d) {
    d = d || new Date();
    function p(n) { return String(n).padStart(2, "0"); }
    return "BILL-" + String(d.getFullYear()).slice(2) + p(d.getMonth() + 1) + p(d.getDate()) +
      "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  /* --------------------- LOCAL BACKEND --------------------- */
  function hasLocalStorage() {
    try { return typeof localStorage !== "undefined"; } catch (e) { return false; }
  }
  var LocalBackend = {
    name: "local",
    _db: null,
    init: function () {
      if (hasLocalStorage()) {
        var raw = localStorage.getItem(LS_DB_KEY);
        if (raw) { try { this._db = JSON.parse(raw); } catch (e) { this._db = null; } }
        if (!this._db) { this._db = seedData(); this._save(); }
      } else {
        this._db = seedData(); // node / non-browser (tests)
      }
      // Migrations: databases saved before waybills/flows and
      // before the item catalogue existed.
      var changed = false;
      if (!Array.isArray(this._db.flows)) { this._db.flows = []; changed = true; }
      if (!Array.isArray(this._db.orders)) { this._db.orders = []; changed = true; }
      if (!Array.isArray(this._db.sales)) { this._db.sales = []; changed = true; }
      if (!Array.isArray(this._db.amzSales)) { this._db.amzSales = []; changed = true; }
      if (!Array.isArray(this._db.amzSnapshots)) { this._db.amzSnapshots = []; changed = true; }
      if (!Array.isArray(this._db.amzStock)) { this._db.amzStock = []; changed = true; }
      if (!this._db.settings) { this._db.settings = { stockEmail: "bula16022008@gmail.com" }; changed = true; }
      if (!this._db.settings.amzPrefixes || typeof this._db.settings.amzPrefixes !== "object") {
        this._db.settings.amzPrefixes = {}; changed = true;
      }
      if (mergeItemCatalogue(this._db)) changed = true;
      if (changed) this._save();
      return Promise.resolve();
    },
    _save: function () {
      if (hasLocalStorage()) localStorage.setItem(LS_DB_KEY, JSON.stringify(this._db));
    },
    snapshot: function () { return this._db; },
    all: function (coll) { return Promise.resolve((this._db[coll] || []).slice()); },
    add: function (coll, data) {
      var rec = Object.assign({}, data);
      if (!rec.id) rec.id = uid(coll.slice(0, 3));
      if (!rec.createdAt) rec.createdAt = nowISO();
      this._db[coll] = this._db[coll] || [];
      this._db[coll].push(rec); this._save();
      return Promise.resolve(rec);
    },
    update: function (coll, id, patch) {
      var arr = this._db[coll] || [];
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].id === id) { arr[i] = Object.assign({}, arr[i], patch); this._save(); return Promise.resolve(arr[i]); }
      }
      return Promise.reject(new Error("Record not found: " + coll + "/" + id));
    },
    remove: function (coll, id) {
      this._db[coll] = (this._db[coll] || []).filter(function (r) { return r.id !== id; });
      this._save(); return Promise.resolve();
    },
    getSettings: function () { return Promise.resolve(Object.assign({}, this._db.settings)); },
    saveSettings: function (patch) {
      this._db.settings = Object.assign({}, this._db.settings, patch); this._save();
      return Promise.resolve(this._db.settings);
    },
    resetToSeed: function () { this._db = seedData(); this._save(); return Promise.resolve(); }
  };

  /* -------------------- FIREBASE BACKEND -------------------- */
  var FirebaseBackend = {
    name: "firebase",
    _fs: null,
    _cache: null,
    init: function (cfg) {
      var self = this;
      if (typeof firebase === "undefined") return Promise.reject(new Error("Firebase SDK not loaded"));
      if (!firebase.apps.length) firebase.initializeApp(cfg);
      this._fs = firebase.firestore();
      // Firestore production rules require request.auth != null.
      // The app has its own PIN login, so use an anonymous Firebase
      // session purely as the transport-level identity.
      var authReady = firebase.auth().currentUser
        ? Promise.resolve()
        : firebase.auth().signInAnonymously();
      return authReady.then(function () { return self._loadAll(); }).then(function () {
        return self._ensureItemCatalogue();
      }).then(function () {
        // Seed Firestore on first run if it is empty.
        if (!self._cache.stores.length) return self._seedRemote();
        return null;
      }).then(function () { self._flushQueue(); });
    },
    _loadAll: function () {
      var self = this, colls = ["users", "stores", "suppliers", "items", "funds", "purchases",
        "transfers", "requests", "dues", "boxes", "flows", "orders", "sales",
        "amzSales", "amzSnapshots", "amzStock"];
      var cache = { settings: { stockEmail: "bula16022008@gmail.com", amzPrefixes: {} }, items: [] };
      var jobs = colls.map(function (c) {
        return self._fs.collection(c).get().then(function (snap) {
          cache[c] = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
        });
      });
      jobs.push(self._fs.collection("meta").doc("settings").get().then(function (d) {
        if (d.exists) cache.settings = d.data();
      }));
      return Promise.all(jobs).then(function () { self._cache = cache; });
    },
    _ensureItemCatalogue: function () {
      // Existing Firestore databases predate the items collection.
      // Derive any missing names from purchases/boxes and persist
      // them; failures leave the in-memory catalogue usable.
      if (!this._cache) return Promise.resolve();
      if (!Array.isArray(this._cache.items)) this._cache.items = [];
      var seen = {};
      this._cache.items.forEach(function (rec) {
        var name = cleanCatalogueName(typeof rec === "string" ? rec : rec && rec.name);
        if (name) seen[name.toLowerCase()] = true;
      });
      var missing = [];
      buildItemCatalogue(this._cache.purchases || [], this._cache.boxes || []).forEach(function (rec) {
        var key = rec.name.toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        var copy = { id: uid("item"), name: rec.name, addedBy: rec.addedBy, image: "", sku: "", asin: "", storeId: null };
        this._cache.items.push(copy);
        missing.push(copy);
      }, this);
      if (!missing.length) return Promise.resolve();
      var batch = this._fs.batch();
      missing.forEach(function (rec) {
        batch.set(this._fs.collection("items").doc(rec.id), stripId(rec));
      }, this);
      return batch.commit().catch(function () {});
    },
    _seedRemote: function () {
      var self = this, seed = seedData(), batch = this._fs.batch();
      ["users", "stores", "suppliers", "items", "funds", "purchases", "transfers", "requests", "dues", "boxes", "flows", "orders", "sales", "amzSales", "amzSnapshots", "amzStock"]
        .forEach(function (c) {
          seed[c].forEach(function (rec) {
            var copy = Object.assign({}, rec), id = copy.id; delete copy.id;
            batch.set(self._fs.collection(c).doc(id), copy);
          });
        });
      batch.set(this._fs.collection("meta").doc("settings"), seed.settings);
      return batch.commit().then(function () { self._cache = seed; });
    },
    snapshot: function () { return this._cache; },
    all: function (coll) { return Promise.resolve((this._cache[coll] || []).slice()); },
    _queue: function (op) {
      if (!hasLocalStorage()) return;
      var q = [];
      try { q = JSON.parse(localStorage.getItem(LS_QUEUE_KEY) || "[]"); } catch (e) {}
      q.push(op); localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(q));
    },
    _flushQueue: function () {
      var self = this;
      if (!hasLocalStorage()) return Promise.resolve();
      var q = [];
      try { q = JSON.parse(localStorage.getItem(LS_QUEUE_KEY) || "[]"); } catch (e) {}
      if (!q.length) return Promise.resolve();
      localStorage.setItem(LS_QUEUE_KEY, "[]");
      return q.reduce(function (p, op) {
        return p.then(function () { return self._apply(op).catch(function () { self._queue(op); }); });
      }, Promise.resolve());
    },
    _apply: function (op) {
      var col = this._fs.collection(op.coll);
      if (op.type === "add") return col.doc(op.data.id).set(stripId(op.data));
      if (op.type === "update") return col.doc(op.id).update(op.patch);
      if (op.type === "remove") return col.doc(op.id).delete();
      return Promise.resolve();
    },
    add: function (coll, data) {
      var rec = Object.assign({}, data);
      if (!rec.id) rec.id = uid(coll.slice(0, 3));
      if (!rec.createdAt) rec.createdAt = nowISO();
      this._cache[coll] = this._cache[coll] || [];
      this._cache[coll].push(rec);
      var self = this;
      return this._fs.collection(coll).doc(rec.id).set(stripId(rec))
        .then(function () { return rec; })
        .catch(function () { self._queue({ type: "add", coll: coll, data: rec }); return rec; });
    },
    update: function (coll, id, patch) {
      var arr = this._cache[coll] || [], found = null;
      for (var i = 0; i < arr.length; i++) if (arr[i].id === id) { arr[i] = Object.assign({}, arr[i], patch); found = arr[i]; }
      var self = this;
      return this._fs.collection(coll).doc(id).update(patch)
        .then(function () { return found; })
        .catch(function () { self._queue({ type: "update", coll: coll, id: id, patch: patch }); return found; });
    },
    remove: function (coll, id) {
      this._cache[coll] = (this._cache[coll] || []).filter(function (r) { return r.id !== id; });
      var self = this;
      return this._fs.collection(coll).doc(id).delete()
        .catch(function () { self._queue({ type: "remove", coll: coll, id: id }); });
    },
    getSettings: function () { return Promise.resolve(Object.assign({}, this._cache.settings)); },
    saveSettings: function (patch) {
      this._cache.settings = Object.assign({}, this._cache.settings, patch);
      return this._fs.collection("meta").doc("settings").set(this._cache.settings, { merge: true })
        .then(function () { return this._cache.settings; })
        .catch(function () { return this._cache.settings; });
    }
  };
  function stripId(rec) { var c = Object.assign({}, rec); delete c.id; return c; }

  /* ------------------------- FACADE ------------------------- */
  function configIsPlaceholder(cfg) {
    if (!cfg) return true;
    return ["apiKey", "authDomain", "projectId", "appId"].some(function (k) {
      return !cfg[k] || String(cfg[k]).indexOf("YOUR_") === 0;
    });
  }

  var GOData = {
    mode: "local",
    _backend: LocalBackend,
    init: function () {
      var cfg = (typeof window !== "undefined" && window.FIREBASE_CONFIG) ||
                (typeof global !== "undefined" && global.FIREBASE_CONFIG);
      if (configIsPlaceholder(cfg)) {
        this.mode = "local"; this._backend = LocalBackend;
        return LocalBackend.init();
      }
      this.mode = "firebase"; this._backend = FirebaseBackend;
      var self = this;
      return FirebaseBackend.init(cfg).catch(function (err) {
        // Fall back to local so the app never hard-fails.
        console.warn("Firebase init failed, falling back to local mode:", err);
        self.mode = "local"; self._backend = LocalBackend;
        return LocalBackend.init();
      });
    },
    snapshot: function () { return this._backend.snapshot(); },
    all: function (c) { return this._backend.all(c); },
    add: function (c, d) { return this._backend.add(c, d); },
    update: function (c, id, p) { return this._backend.update(c, id, p); },
    remove: function (c, id) { return this._backend.remove(c, id); },
    getSettings: function () { return this._backend.getSettings(); },
    saveSettings: function (p) { return this._backend.saveSettings(p); },
    flushQueue: function () {
      if (this._backend === FirebaseBackend) return FirebaseBackend._flushQueue();
      return Promise.resolve();
    },
    // pure helpers (shared with tests)
    seedData: seedData,
    computeStoreStats: computeStoreStats,
    computeStock: computeStock,
    amzReceived: amzReceived,
    amzReconcile: amzReconcile,
    parseBoxItems: parseBoxItems,
    buildItemCatalogue: buildItemCatalogue,
    makeBillNo: makeBillNo,
    uid: uid
  };

  global.GOData = GOData;
  if (typeof module !== "undefined" && module.exports) module.exports = GOData;
})(typeof window !== "undefined" ? window : globalThis);
