(() => {
  // src/store.js
  var idb = new Promise((ok, no) => {
    const r = indexedDB.open("bookshelf", 2);
    r.onupgradeneeded = () => {
      for (const n of ["books", "files", "draft"]) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n);
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  var run = async (store, mode, fn) => {
    const t = (await idb).transaction(store, mode), q = fn(t.objectStore(store));
    return new Promise((ok, no) => {
      t.oncomplete = () => ok(q.result);
      t.onerror = t.onabort = () => no(t.error?.name === "QuotaExceededError" ? { code: "quota_exceeded" } : t.error);
    });
  };
  var photos = /* @__PURE__ */ new Map();
  var urls = /* @__PURE__ */ new Map();
  var urlOf = (id) => {
    let u = urls.get(id);
    if (!u && photos.has(id)) urls.set(id, u = URL.createObjectURL(photos.get(id)));
    return u;
  };
  var ready = (async () => {
    const [keys, blobs] = await Promise.all([run("files", "readonly", (s) => s.getAllKeys()), run("files", "readonly", (s) => s.getAll())]);
    keys.forEach((k, i) => photos.set(k, blobs[i]));
  })();
  navigator.storage?.persist?.().catch(() => {
  });
  var PARTS = ["front", "spine", "back"];
  var kept = {};
  window.draft = {
    async save(d) {
      const rest = { ...d }, t = (await idb).transaction("draft", "readwrite"), s = t.objectStore("draft");
      for (const k of PARTS) {
        delete rest[k];
        if (kept[k] !== d[k]) {
          s.put(d[k] || "", k);
          kept[k] = d[k];
        }
      }
      s.put(rest, "now");
      return new Promise((ok, no) => {
        t.oncomplete = ok;
        t.onerror = t.onabort = () => {
          kept = {};
          no(t.error);
        };
      });
    },
    async load() {
      const now = await run("draft", "readonly", (s) => s.get("now"));
      if (now) for (const k of PARTS) now[k] ??= await run("draft", "readonly", (s) => s.get(k)) || "";
      return now;
    },
    clear: () => {
      kept = {};
      return run("draft", "readwrite", (s) => s.clear());
    }
  };
  window.blobUrl = (id) => urlOf(id) || "";
  window.photoBlob = (id) => photos.get(id);
  window.smallUrl = (id) => urlOf(id + "~s");
  var wanted = [];
  var spare = (f) => (window.requestIdleCallback || setTimeout)(f, { timeout: 2e4 });
  var making = false;
  async function makeSmall() {
    const id = wanted.pop();
    if (!id) {
      making = false;
      return;
    }
    if (!document.hidden && !photos.has(id + "~s")) try {
      const blob = photos.get(id);
      if (blob) {
        const b = await createImageBitmap(blob), r = Math.min(1, 720 / Math.max(b.width, b.height));
        if (r < 0.8) {
          const c = new OffscreenCanvas(Math.max(1, Math.round(b.width * r)), Math.max(1, Math.round(b.height * r))), g = c.getContext("2d");
          g.imageSmoothingQuality = "high";
          g.drawImage(b, 0, 0, c.width, c.height);
          const small2 = await c.convertToBlob({ type: "image/jpeg", quality: 0.88 });
          if (photos.has(id)) {
            await run("files", "readwrite", (s) => s.put(small2, id + "~s"));
            photos.set(id + "~s", small2);
          }
        }
        b.close();
      }
    } catch {
    }
    setTimeout(() => spare(makeSmall), 220);
  }
  var small = (books) => {
    for (const b of books) for (const id of [b.front, b.spine]) if (id && !id.startsWith("data:") && photos.has(id) && !photos.has(id + "~s") && !wanted.includes(id)) wanted.push(id);
    if (!making && wanted.length) {
      making = true;
      spare(makeSmall);
    }
  };
  var snapshot = (id, data) => ({ id, exists: true, data: () => data });
  var db = {
    doc(path) {
      const id = path.split("/")[1];
      return { set: async (v) => {
        await run("books", "readwrite", (s) => s.put(v, id));
        small([v]);
      }, delete: () => run("books", "readwrite", (s) => s.delete(id)) };
    },
    collection: () => ({
      async onSnapshot(next, fail) {
        try {
          const [ids, all] = await Promise.all([run("books", "readonly", (s) => s.getAllKeys()), run("books", "readonly", (s) => s.getAll())]);
          next({ empty: !ids.length, docs: ids.map((id, i) => snapshot(id, all[i])), metadata: { fromCache: false } });
          setTimeout(() => small(all), 5e3);
        } catch (e) {
          fail?.(e);
        }
      }
    })
  };
  var assets = {
    async upload(blob) {
      const id = crypto.randomUUID();
      await run("files", "readwrite", (s) => s.put(blob, id));
      photos.set(id, blob);
      return { id };
    },
    async delete(id) {
      for (const k of [id, id + "~s"]) {
        await run("files", "readwrite", (s) => s.delete(k));
        if (urls.has(k)) URL.revokeObjectURL(urls.get(k));
        urls.delete(k);
        photos.delete(k);
      }
    }
  };
  window.claude = { use: async (name) => {
    await ready;
    return { db, assets }[name] ?? null;
  } };

  // src/web.js
  var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  var installed = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  window.appVersion = async () => "3.0.1";
  window.checkUpdate = async () => "";
  window.onLook = (look) => {
    document.querySelector("meta[name=theme-color]").content = look === "dark" ? "#000000" : "#e8e8ed";
  };
  window.saveFile = async (name, parts) => {
    const file = new File(parts, name, { type: "application/json" });
    if (ios && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
      } catch (e) {
        if (e.name !== "AbortError") throw e;
      }
      return "";
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
    return "\uB2E4\uC6B4\uB85C\uB4DC \uD3F4\uB354\uC5D0 \uC800\uC7A5\uD588\uC5B4\uC694";
  };
  if (ios) {
    if (!installed) {
      const note = () => window.pop?.("\uACF5\uC720 \uBC84\uD2BC\uC744 \uB20C\uB7EC \uD648 \uD654\uBA74\uC5D0 \uCD94\uAC00\uD574 \uC8FC\uC138\uC694");
      addEventListener("load", () => setTimeout(note, 2400));
      addEventListener("click", (e) => {
        if (e.target.closest("#add")) setTimeout(note, 500);
      });
    }
  } else {
    addEventListener("load", () => {
      history.pushState(1, "");
      addEventListener("popstate", () => {
        if (window.appBack?.()) history.pushState(1, "");
        else history.back();
      });
    });
  }
  if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {
  }));
})();
