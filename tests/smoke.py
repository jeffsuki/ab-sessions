"""UI smoke test: runs the app against tests/fakeSupabase.js and walks the core loop.
Usage: python3 tests/smoke.py <screenshot-dir>   (run from the project root)"""
import subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright, expect

shots = sys.argv[1] if len(sys.argv) > 1 else "."
srv = subprocess.Popen(["npx", "vite", "--config", "vite.smoke.config.js", "--port", "5199", "--strictPort"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(60):
        try: urllib.request.urlopen("http://localhost:5199/"); break
        except Exception: time.sleep(0.5)
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page(viewport={"width": 1280, "height": 900})
        page.route("**/fonts.googleapis.com/**", lambda r: r.fulfill(status=200, content_type="text/css", body=""))  # no web fonts offline
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: errors.append(f"console: {m.text}") if m.type == "error" else None)
        page.on("dialog", lambda d: d.accept())
        # existing steps drive the one-target-at-a-time view; the board view is tested separately below
        page.add_init_script("try { if (!localStorage.getItem('ab:session-view')) localStorage.setItem('ab:session-view', 'focus') } catch (e) {}")
        page.goto("http://localhost:5199/")
        expect(page.get_by_role("heading", name="Klien", exact=True)).to_be_visible()

        # client
        page.get_by_role("button", name="Tambah klien").click()
        page.get_by_label("Nama lengkap").fill("Klien Uji")
        page.get_by_label("Tanggal lahir").fill("2020-05-21")
        page.get_by_role("button", name="Simpan").click()
        expect(page.get_by_role("heading", name="Klien Uji")).to_be_visible()

        def add_target(title, method, extra=None):
            page.get_by_role("button", name="Tambah target").click()
            page.get_by_label("Judul").fill(title)
            page.get_by_label("Data collection method").select_option(method)
            page.get_by_label("Status").select_option("in_acquisition")
            if extra: extra()
            page.get_by_role("button", name="Simpan").click()
            expect(page.locator(".item", has_text=title)).to_be_visible()

        add_target("Manding verbal", "prompting", lambda: page.get_by_label("Jumlah sesi").fill("1"))
        add_target("Tacting warna", "trial")
        add_target("Tantrum", "frequency")
        add_target("Duduk tenang", "duration")
        add_target("Respon nama", "latency")
        add_target("Stimming", "interval")
        add_target("Probe warna", "probe")
        add_target("Persen", "percentage")
        page.screenshot(path=f"{shots}/program.png", full_page=True)

        # session: one target in focus, picked from the rail
        page.get_by_role("button", name="Mulai sesi").click()
        rail = lambda t: page.locator(".rail-item", has_text=t)
        focus = page.locator(".focus")
        expect(rail("Manding verbal")).to_be_visible()
        assert page.locator(".rail-item").count() == 8, page.locator(".rail-item").count()

        rail("Manding verbal").click()
        for _ in range(5): focus.locator(".rung", has_text="Independent").click()
        focus.locator(".rung", has_text="Full Physical").click()
        focus.locator(".rung", has_text="Incorrect").click()
        focus.get_by_role("button", name="Urungkan").click()           # undo the Incorrect tap
        focus.get_by_placeholder("Komentar untuk target ini").fill("Bagus hari ini")
        expect(focus.locator(".focus-result")).to_have_text("5× Id (dari 6), kriteria tercapai")
        page.screenshot(path=f"{shots}/board.png", full_page=True)

        rail("Duduk tenang").click()
        focus.get_by_role("button", name="Mulai hitung durasi").click()
        rail("Tacting warna").click()                                  # timer keeps running while elsewhere
        expect(rail("Duduk tenang")).to_contain_text("Timer berjalan")
        for _ in range(9): focus.get_by_role("button", name="Benar", exact=True).click()
        focus.get_by_role("button", name="Salah", exact=True).click()
        expect(focus.locator(".focus-result")).to_have_text("90% (9/10), kriteria tercapai")
        page.wait_for_timeout(1200)
        rail("Duduk tenang").click()
        focus.get_by_role("button", name="Berhenti dan simpan").click()

        rail("Tantrum").click(); focus.get_by_label("Diamati, tidak ada kejadian").check()
        rail("Stimming").click()
        focus.locator(".cells button").nth(0).click()
        focus.locator(".cells button").nth(1).click(); focus.locator(".cells button").nth(1).click()
        expect(focus.locator(".focus-result")).to_contain_text("50% interval (1/2)")
        rail("Probe warna").click(); focus.get_by_role("button", name="Ya, benar").click()
        rail("Persen").click(); focus.locator(".rung", has_text="Benar").click()
        focus.get_by_role("button", name="Berikutnya").is_disabled()
        expect(page.get_by_text("Tersimpan")).to_be_visible(timeout=5000)

        page.get_by_role("button", name="Akhiri sesi").click()
        expect(page.get_by_role("heading", name="Periksa sebelum mengakhiri")).to_be_visible()
        page.screenshot(path=f"{shots}/review.png")
        page.get_by_role("button", name="Simpan dan akhiri sesi").click()

        # back on the overview: one decision waiting -> accept
        expect(page.get_by_role("heading", name="Perlu keputusan (1)")).to_be_visible()
        page.screenshot(path=f"{shots}/overview.png", full_page=True)
        page.get_by_role("button", name="Terima").click()
        expect(page.get_by_role("heading", name="Riwayat keputusan (1)")).to_be_visible()
        expect(page.get_by_role("heading", name="Perlu keputusan (1)")).to_have_count(0)

        db = page.evaluate("window.__db")
        by_title = {t["title"]: t for t in db["targets"]}
        assert by_title["Manding verbal"]["status"] == "mastered" and by_title["Manding verbal"]["mastered_at"], by_title["Manding verbal"]
        assert by_title["Tacting warna"]["status"] == "in_acquisition"
        ent = {next(t["title"] for t in db["targets"] if t["id"] == e["target_id"]): e for e in db["session_entries"]}
        mv = ent["Manding verbal"]
        assert mv["value"] == 5 and mv["success"] is True and mv["comment"] == "Bagus hari ini"
        assert mv["data"]["counts"] == {"Id": 5, "FP": 1, "Ic": 0} and mv["data"]["seq"] == ["Id"] * 5 + ["FP"], mv["data"]
        assert ent["Tacting warna"]["value"] == 90 and ent["Tantrum"]["recorded"] is True and ent["Tantrum"]["value"] == 0
        assert ent["Respon nama"]["recorded"] is False, "untouched target must not be saved as a record"
        assert ent["Probe warna"]["success"] is True and ent["Duduk tenang"]["value"] >= 1
        assert db["sessions"][0]["status"] == "completed"

        # program detail with chart + records
        page.locator(".tabs a", has_text="Program").click()
        page.locator(".item", has_text="Manding verbal").click()
        expect(page.locator(".chart svg circle").first).to_be_visible()
        expect(page.get_by_role("heading", name="Session records (1)")).to_be_visible()

        # completed session opens read-only; profile
        page.locator(".tabs a", has_text="Sesi").click()
        page.get_by_role("button", name="Lihat").click()
        expect(page.get_by_text("Sesi selesai, hanya bisa dilihat")).to_be_visible()
        expect(page.locator(".focus .rung").first).to_be_disabled()
        page.get_by_role("button", name="Keluar dari sesi").click()
        page.locator(".tabs a", has_text="Profil").click()
        expect(page.get_by_role("heading", name="ABC data")).to_be_visible()

        # report writer: Word download, per-target note, publish
        page.locator(".tabs a", has_text="Laporan").click()
        page.get_by_role("button", name="Tulis laporan baru").click()
        expect(page.get_by_role("heading", name="Judul dan periode")).to_be_visible()
        page.locator(".rail-item", has_text="Manding verbal").click()
        expect(page.locator(".focus .chart svg")).to_be_visible()
        page.get_by_label("Catatan untuk orang tua").fill("Sudah meminta secara mandiri.")
        expect(page.locator(".sync.synced")).to_be_visible()
        page.screenshot(path=f"{shots}/report.png")
        with page.expect_download(timeout=20000) as dl:
            page.get_by_role("button", name="Download Word").click()
        dl.value.save_as(f"{shots}/smoke_report.docx")

        # bad signal: keep typing, reload the page, nothing is lost, then it syncs
        page.evaluate("sessionStorage.setItem('__offline', '1')")
        page.locator(".rail-item", has_text="Pembuka").click()
        page.get_by_label("Pembuka").fill("Ditulis saat sinyal hilang.")
        page.locator(".rail-item", has_text="Tacting warna").click()
        page.get_by_label("Catatan untuk orang tua").fill("Catatan kedua tanpa sinyal.")
        expect(page.locator(".sync.offline")).to_be_visible(timeout=8000)
        rep = page.evaluate("JSON.parse(JSON.stringify(window.__db.reports))")
        assert len(rep) == 1 and "sinyal hilang" not in rep[0]["body"]["intro"], "server must not have the offline text yet"
        report_url = page.url
        page.reload()                       # still no signal after reopening the page
        page.locator(".rail-item", has_text="Pembuka").click()
        expect(page.get_by_label("Pembuka")).to_have_value("Ditulis saat sinyal hilang.")
        expect(page.get_by_text("Sedang tanpa sinyal")).to_be_visible()
        page.evaluate("sessionStorage.removeItem('__offline'); window.dispatchEvent(new Event('online'))")
        expect(page.locator(".sync.synced")).to_be_visible(timeout=8000)
        rep = page.evaluate("JSON.parse(JSON.stringify(window.__db.reports))")
        assert len(rep) == 1 and rep[0]["body"]["intro"] == "Ditulis saat sinyal hilang.", rep
        assert "Catatan kedua tanpa sinyal." in rep[0]["body"]["notes"].values() and "Sudah meminta secara mandiri." in rep[0]["body"]["notes"].values(), rep[0]["body"]["notes"]
        page.get_by_role("button", name="Publish").click()
        expect(page.locator(".sync.synced")).to_be_visible(timeout=8000)
        assert page.evaluate("window.__db.reports[0].status") == "published"
        print("offline report scenario ok")

        # databank picker: curricula on the left, grouped by subcategory, pick a whole group
        page.goto(page.url.split("#")[0] + "#/clients")
        page.locator(".person", has_text="Klien Uji").click()
        page.locator(".tabs a", has_text="Program").click()
        page.get_by_role("button", name="Ambil dari databank").click()
        expect(page.locator(".bank-cats button", has_text="Manding")).to_contain_text("2")
        expect(page.locator(".bank-h", has_text="Requesting actions")).to_be_visible()
        page.screenshot(path=f"{shots}/databank.png")
        page.locator(".bank-h", has_text="Requesting actions").get_by_text("Pilih semua").click()
        page.locator(".bank-cats button", has_text="Tacting").click()
        page.get_by_text("Tact color: red").click()
        expect(page.get_by_label("Langsung diajarkan (In acquisition)")).to_be_checked()
        page.get_by_label("Langsung diajarkan (In acquisition)").uncheck()
        page.get_by_role("button", name="Tambahkan 3 target").click()
        expect(page.locator(".item", has_text="Tact color: red")).to_be_visible()
        assert page.evaluate("window.__db.targets.filter(t => ['Mand for help','Mand for more','Tact color: red'].includes(t.title) && t.status === 'pending').length") == 3
        # a waiting target starts being taught with one tap
        page.locator(".item", has_text="Tact color: red").get_by_role("button", name="Mulai ajarkan").click()
        page.wait_for_function("window.__db.targets.find(t => t.title === 'Tact color: red').status === 'in_acquisition'")
        assert page.evaluate("!!window.__db.targets.find(t => t.title === 'Tact color: red').introduced_at")

        # client list shows the client; Pustaka + Tim load
        page.goto("http://localhost:5199/#/clients")
        expect(page.locator(".person", has_text="Klien Uji")).to_contain_text("8 program berjalan")
        page.screenshot(path=f"{shots}/clients.png")
        for path, text in [("/repo/curricula", "Curricula"), ("/repo/prompts", "Prompting"), ("/repo/behaviors", "Problem behavior codes"), ("/team", "Staf & akses")]:
            page.goto(f"http://localhost:5199/#{path}")
            expect(page.get_by_role("heading", name=text)).to_be_visible()

        # a brand-new client is guided to Program instead of hitting an error
        page.goto("http://localhost:5199/#/clients")
        page.get_by_role("button", name="Tambah klien").click()
        page.get_by_label("Nama lengkap").fill("Klien Baru")
        page.get_by_role("button", name="Simpan").click()
        page.locator(".tabs a", has_text="Sesi").click()
        expect(page.get_by_text("Klien ini belum punya program")).to_be_visible()
        expect(page.get_by_role("button", name="Mulai sesi")).to_have_count(0)
        page.get_by_role("button", name="Pilih program dulu").click()
        page.get_by_role("button", name="Ambil dari databank").click()
        page.get_by_text("Mand for help").click()
        page.get_by_role("button", name="Tambahkan 1 target").click()
        page.get_by_role("button", name="Mulai sesi").click()
        expect(page.locator(".rail-item", has_text="Mand for help")).to_be_visible()
        page.get_by_role("button", name="Keluar dari sesi").click()

        # Pustaka > Databank: one tab per curriculum on the left
        page.goto("http://localhost:5199/#/repo/databank")
        expect(page.locator(".lib-tabs a.on")).to_contain_text("Manding")
        expect(page.locator(".lib-main")).to_contain_text("Mand for help")
        page.locator(".lib-tabs a", has_text="Tacting").click()
        expect(page.locator(".lib-main h2")).to_contain_text("Tacting (1)")
        expect(page.locator(".lib-main")).to_contain_text("Tact color: red")
        expect(page.locator(".lib-main")).not_to_contain_text("Mand for help")
        page.get_by_placeholder("Cari di semua curriculum").fill("mand")
        expect(page.locator(".lib-main h2")).to_contain_text("Hasil pencarian (2)")
        page.get_by_placeholder("Cari di semua curriculum").fill("")
        page.screenshot(path=f"{shots}/library.png")

        # phone width: session screen still usable
        page.set_viewport_size({"width": 390, "height": 800})
        page.goto("http://localhost:5199/#/clients")
        page.locator(".person", has_text="Klien Uji").click()
        page.get_by_role("button", name="Mulai sesi").click()
        expect(page.locator(".rail-item").first).to_be_visible()
        page.locator(".rail-item", has_text="Tacting warna").click()
        page.screenshot(path=f"{shots}/phone.png")
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "horizontal page scroll on phone"

        # session with bad signal: taps survive a reload and reach the server later
        page.evaluate("sessionStorage.setItem('__offline', '1')")
        page.get_by_role("button", name="Benar", exact=True).click()
        page.get_by_role("button", name="Benar", exact=True).click()
        page.get_by_placeholder("Komentar untuk target ini").fill("Ditulis tanpa sinyal")
        expect(page.get_by_text("Sinyal terputus")).to_be_visible(timeout=8000)
        page.reload()
        page.evaluate("sessionStorage.removeItem('__offline')")
        page.reload()
        page.locator(".rail-item", has_text="Tacting warna").click()
        expect(page.get_by_placeholder("Komentar untuk target ini")).to_have_value("Ditulis tanpa sinyal")
        expect(page.locator(".sess-top .sub")).to_contain_text("Tersimpan", timeout=8000)
        page.wait_for_function("window.__db.session_entries.some(e => e.comment === 'Ditulis tanpa sinyal' && e.data.trials && e.data.trials.length === 2)", timeout=8000)
        print("offline session scenario ok")
        page.set_viewport_size({"width": 390, "height": 800})
        page.goto(report_url)
        page.screenshot(path=f"{shots}/report-phone.png")
        # grouped target: one goal, several items, each recorded on its own; then the board view
        page.set_viewport_size({"width": 1280, "height": 900})
        page.goto("http://localhost:5199/#/clients")
        page.locator(".person", has_text="Klien Baru").click()
        page.locator(".tabs a", has_text="Program").click()
        page.get_by_role("button", name="Tambah target").click()
        page.get_by_label("Judul").fill("Identify action")
        page.get_by_label("Data collection method").select_option("trial")
        page.get_by_label("Status").select_option("in_acquisition")
        page.get_by_text("Grup target: beberapa item").click()
        page.get_by_label("Item dalam grup, satu per baris").fill("tidur\nberdiri\nduduk")
        page.get_by_role("button", name="Simpan").click()
        expect(page.locator(".tgroup", has_text="Identify action")).to_contain_text("Grup, 3 item")
        expect(page.locator(".tgroup .item.sub")).to_have_count(3)
        g = page.evaluate("window.__db.targets.find(t => t.title === 'Identify action')")
        assert g["kind"] == "group" and page.evaluate("window.__db.targets.filter(t => t.group_id === '%s' && t.status === 'in_acquisition').length" % g["id"]) == 3
        page.locator(".tgroup .item", has_text="Identify action").first.click()
        page.get_by_placeholder("Tambah item, pisahkan dengan koma").fill("menangis, mandi")
        page.get_by_role("button", name="Tambah item").click()
        expect(page.locator(".list .item")).to_have_count(5)
        # board view: all targets visible, the group as one card holding its items
        page.get_by_role("button", name="Lanjutkan sesi").click()
        page.get_by_role("button", name="Tambah target").click()
        page.locator(".modal .item", has_text="Identify action: tidur").click()
        page.get_by_role("button", name="Tambah target").click()
        page.locator(".modal .item", has_text="Identify action: duduk").click()
        page.get_by_role("button", name="Papan").click()
        solo = page.locator(".bcard", has_text="Mand for help")
        solo.get_by_role("button", name="Benar, 0").click()
        solo.get_by_role("button", name="Benar, 1").click()
        solo.get_by_role("button", name="Salah, 0").click()
        solo.get_by_role("button", name="Kurangi Salah").click()          # the bar under a tile takes one back
        expect(solo.locator(".bcard-res")).to_have_text("100% (2/2)")
        grp = page.locator(".bcard", has_text="Identify action")
        expect(grp.locator(".pager button")).to_have_count(2)
        expect(grp.locator(".bcard-item")).to_contain_text("tidur")
        grp.get_by_role("button", name="Benar, 0").click()
        grp.get_by_role("button", name="Benar, 1").click()
        expect(grp.locator(".bcard-res")).to_have_text("100% (2/2)")
        grp.get_by_role("button", name="Item berikutnya").click()
        expect(grp.locator(".bcard-item")).to_contain_text("duduk")
        grp.get_by_label("Catat Identify action: duduk").uncheck(force=True)
        expect(grp).to_contain_text("Dilewati pada sesi ini")
        solo.get_by_role("button", name="Komentar Mand for help").click()
        solo.get_by_placeholder("Komentar untuk target ini").fill("Butuh jeda")
        page.get_by_role("tab", name="Komentar").click()
        expect(page.get_by_label("Mand for help")).to_have_value("Butuh jeda")
        page.get_by_role("tab", name="Target").click()
        page.get_by_role("button", name="Aktivitas").click()
        expect(page.locator(".modal")).to_contain_text("Mand for help: Salah −1")
        page.get_by_role("button", name="Tutup").click()
        page.wait_for_function("window.__db.session_entries.some(e => e.data.trials && e.data.trials.length === 2 && window.__db.targets.find(t => t.id === e.target_id).title === 'tidur')")
        page.screenshot(path=f"{shots}/board-view.png")
        page.set_viewport_size({"width": 390, "height": 800}); page.screenshot(path=f"{shots}/board-view-phone.png")
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "board scrolls sideways on phone"
        page.set_viewport_size({"width": 1280, "height": 900})
        page.get_by_role("button", name="Fokus").click()
        expect(page.locator(".rail-item", has_text="Identify action: tidur")).to_be_visible()
        print("grouped target and board view ok")

        # every main screen at phone, tablet (portrait + landscape) and desktop width: no sideways page scroll
        cid = page.evaluate("window.__db.clients[0].id"); sid = page.evaluate("window.__db.sessions.find(s => s.status === 'in_progress').id")
        rid = page.evaluate("window.__db.reports[0].id")
        screens = {"clients": "/clients", "overview": f"/clients/{cid}/overview", "program": f"/clients/{cid}/program", "sessions": f"/clients/{cid}/sessions",
                   "reports": f"/clients/{cid}/reports", "profile": f"/clients/{cid}/profile", "databank": "/repo/databank", "team": "/team",
                   "session": f"/session/{sid}", "report": f"/report/{cid}/{rid}"}
        for label, (w, h) in {"phone": (390, 800), "tablet": (768, 1024), "tablet-wide": (1024, 768), "desktop": (1366, 800)}.items():
            page.set_viewport_size({"width": w, "height": h})
            for name, path in screens.items():
                page.goto(f"http://localhost:5199/#{path}")
                page.wait_for_timeout(250)
                over = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                assert over <= 0, f"{name} at {label} ({w}px) scrolls sideways by {over}px"
                if name in ("overview", "session", "clients", "sessions", "databank"): page.screenshot(path=f"{shots}/{label}-{name}.png")
            # the databank picker inside a modal
            page.goto(f"http://localhost:5199/#/clients/{cid}/program")
            page.get_by_role("button", name="Ambil dari databank").click()
            expect(page.locator(".bank-cats button").first).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth - window.innerWidth") <= 0, f"databank picker at {label}"
            page.screenshot(path=f"{shots}/{label}-picker.png")
        print("responsive check ok: phone, tablet, tablet-wide, desktop")
        b.close()
    if errors:
        print("BROWSER ERRORS:"); [print(" ", e) for e in errors]; sys.exit(1)
    print("smoke test passed, no console errors")
finally:
    srv.terminate()
