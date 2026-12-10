"""UI smoke test: runs the app against tests/fakeSupabase.js and walks the core loop.
Usage: python3 tests/smoke.py <screenshot-dir>   (run from the project root)"""
import re, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright, expect

shots = sys.argv[1] if len(sys.argv) > 1 else "."

def skip_probes(page):
    """A session with unprobed targets asks first; these scenarios are about recording, so answer once for all."""
    page.wait_for_selector(".sess-top")
    page.wait_for_timeout(400)
    b = page.locator(".pnote").get_by_role("button", name="Record all without probe")
    if b.count(): b.click()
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
        expect(page.get_by_role("heading", name="Clients", exact=True)).to_be_visible()

        # client
        page.get_by_role("button", name="Add client").click()
        page.get_by_label("Full name").fill("Klien Uji")
        page.get_by_label("Date of birth").fill("2020-05-21")
        page.get_by_role("button", name="Save").click()
        expect(page.get_by_role("heading", name="Klien Uji")).to_be_visible()

        def add_target(title, method, extra=None):
            page.get_by_role("button", name="Add target").click()
            page.get_by_label("Title").fill(title)
            page.get_by_label("Data collection method").select_option(method)
            page.locator(".modal").get_by_label("Status").select_option("in_acquisition")
            if extra: extra()
            page.get_by_role("button", name="Save").click()
            expect(page.locator(".item", has_text=title)).to_be_visible()

        add_target("Manding verbal", "prompting", lambda: page.get_by_label("Number of sessions").fill("1"))
        add_target("Tacting warna", "trial")
        add_target("Tantrum", "frequency")
        add_target("Duduk tenang", "duration")
        add_target("Respon nama", "latency")
        add_target("Stimming", "interval")
        add_target("Probe warna", "probe")
        add_target("Persen", "percentage")
        page.screenshot(path=f"{shots}/program.png", full_page=True)

        # session: one target in focus, picked from the rail
        page.get_by_role("button", name="Start session").click()
        rail = lambda t: page.locator(".rail-item", has_text=t)
        focus = page.locator(".focus")
        expect(rail("Manding verbal")).to_be_visible()
        assert page.locator(".rail-item").count() == 8, page.locator(".rail-item").count()

        rail("Manding verbal").click()
        # never probed: the session reminds once at the top, and each target asks before it can be recorded
        expect(page.locator(".pnote")).to_contain_text("8 targets have not been probed")
        expect(focus.locator(".pgate")).to_contain_text("Not probed yet")
        expect(focus.locator(".rung")).to_have_count(0)
        focus.get_by_role("button", name="Probe first").click()               # the probe runs inside the session
        for k in (1, 2, 3):
            page.locator(".modal").get_by_role("button", name=f"Manding verbal, trial {k}: empty").click()
            page.locator(".modal").get_by_role("button", name=f"Manding verbal, trial {k}: Yes").click()   # second tap = No
        page.locator(".modal").get_by_role("button", name="Probe in: keep teaching").click()
        expect(focus.locator(".ptag")).to_have_text("Probe in")
        expect(focus.locator(".pgate")).to_have_count(0)
        expect(page.locator(".pnote")).to_contain_text("7 targets have not been probed")
        page.locator(".pnote").get_by_role("button", name="Record all without probe").click()
        expect(page.locator(".pnote")).to_have_count(0)
        for _ in range(5): focus.locator(".rung", has_text="Independent").click()
        focus.locator(".rung", has_text="Full Physical").click()
        focus.locator(".rung", has_text="Incorrect").click()
        focus.get_by_role("button", name="Undo").click()           # undo the Incorrect tap
        focus.get_by_placeholder("Comment for this target").fill("Bagus hari ini")
        expect(focus.locator(".focus-result")).to_have_text("5× Id (of 6), criteria met")
        page.screenshot(path=f"{shots}/board.png", full_page=True)

        rail("Duduk tenang").click()
        focus.get_by_role("button", name="Start timing").click()
        rail("Tacting warna").click()                                  # timer keeps running while elsewhere
        expect(rail("Duduk tenang")).to_contain_text("Timer running")
        for _ in range(9): focus.get_by_role("button", name="Correct", exact=True).click()
        focus.get_by_role("button", name="Incorrect", exact=True).click()
        expect(focus.locator(".focus-result")).to_have_text("90% (9/10), criteria met")
        page.wait_for_timeout(1200)
        rail("Duduk tenang").click()
        focus.get_by_role("button", name="Stop and save").click()

        rail("Tantrum").click(); focus.get_by_label("Observed, no occurrence").check()
        rail("Stimming").click()
        focus.locator(".cells button").nth(0).click()
        focus.locator(".cells button").nth(1).click(); focus.locator(".cells button").nth(1).click()
        expect(focus.locator(".focus-result")).to_contain_text("50% interval (1/2)")
        rail("Probe warna").click(); focus.get_by_role("button", name="Yes, correct").click()
        rail("Persen").click(); focus.locator(".rung", has_text=re.compile(r"^\s*Correct")).click()
        focus.get_by_role("button", name="Next").is_disabled()
        expect(page.get_by_text("Saved")).to_be_visible(timeout=5000)

        page.get_by_role("button", name="End session").click()
        expect(page.get_by_role("heading", name="Review before ending")).to_be_visible()
        page.screenshot(path=f"{shots}/review.png")
        page.get_by_role("button", name="Save and end session").click()

        # back on the overview: one decision waiting -> accept
        expect(page.get_by_role("heading", name="Needs a decision (1)")).to_be_visible()
        page.screenshot(path=f"{shots}/overview.png", full_page=True)
        page.get_by_role("button", name="Accept").click()
        expect(page.get_by_role("heading", name="Decision history (1)")).to_be_visible()
        expect(page.get_by_role("heading", name="Needs a decision (1)")).to_have_count(0)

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
        page.locator(".tabs a", has_text="Binder").click()
        # first view shows every target: In acquisition first, Mastered after; two filter boxes
        titles = page.locator(".list .item.prow b").all_inner_texts()
        assert titles[-1].strip().endswith("Manding verbal") and len(titles) == 8, titles
        page.get_by_label("Filter by status").select_option("mastered")
        expect(page.locator(".list .item.prow")).to_have_count(1)
        page.get_by_label("Filter by status").select_option("")
        expect(page.get_by_role("button", name="Target", exact=True)).to_be_visible()
        page.locator(".item", has_text="Manding verbal").locator("b").first.click()
        # the row opens in place: details, then graph, then session records (no new page)
        panel = page.locator(".tpanel")
        expect(panel.get_by_role("heading", name="Details")).to_be_visible()
        assert "/program" in page.url and page.url.rstrip("/").endswith("/program"), page.url
        expect(panel.locator(".chart svg path").first).to_be_visible()          # prompts are drawn in their own shapes
        expect(panel.get_by_role("heading", name="Session records")).to_be_visible()
        expect(panel.locator("table.recs .rc.on", has_text="5")).to_have_css("background-color", "rgb(103, 80, 164)")   # Id, Blüm purple
        panel.get_by_role("button", name="Percentage").click()
        expect(panel.locator("table.recs .rc.on", has_text="83%")).to_be_visible()
        panel.get_by_role("button", name="Frequency").click()
        page.screenshot(path=f"{shots}/target-open.png", full_page=True)
        # a record can be corrected afterwards
        panel.locator(".rowmenu summary").click()
        panel.get_by_role("button", name="Edit record").click()
        page.locator(".modal").get_by_label("Independent").fill("6")
        page.get_by_role("button", name="Save record").click()
        page.wait_for_function("window.__db.session_entries.some(e => e.value === 6 && e.data.counts.Id === 6 && e.data.seq.length === 7)")
        expect(panel.locator("table.recs .rc.on", has_text="6")).to_be_visible()
        # a mastered target can be switched by hand to [PROBE OUT] Mastered (no maintenance) and back
        panel.get_by_role("button", name="Set probe out (no maintenance)").click()
        page.wait_for_function("window.__db.targets.find(t => t.title === 'Manding verbal').maintenance.probe_out === true")
        expect(page.locator(".item.prow", has_text="Manding verbal").first).to_contain_text("Probe out")
        page.locator(".tpanel").get_by_role("button", name="Set probe in (maintenance needed)").click()
        page.wait_for_function("window.__db.targets.find(t => t.title === 'Manding verbal').maintenance.enabled === true")
        page.locator(".item", has_text="Manding verbal").locator("b").first.click()   # click again to close
        expect(page.locator(".tpanel")).to_have_count(0)

        # completed session opens read-only; profile
        page.locator(".tabs a", has_text="Sessions").click()
        page.get_by_role("button", name="View").click()
        expect(page.get_by_text("Session finished, view only")).to_be_visible()
        expect(page.locator(".focus .rung").first).to_be_disabled()
        page.get_by_role("button", name="Leave session").click()
        page.locator(".tabs a", has_text="Profile").click()
        expect(page.get_by_role("heading", name="ABC data")).to_be_visible()

        # report writer: Word download, per-target note, publish
        page.locator(".tabs a", has_text="Reports").click()
        page.get_by_role("button", name="Write new report").click()
        expect(page.get_by_role("heading", name="Title and period")).to_be_visible()
        page.locator(".rail-item", has_text="Manding verbal").click()
        expect(page.locator(".focus .chart svg")).to_be_visible()
        page.get_by_label("Notes for parents").fill("Sudah meminta secara mandiri.")
        expect(page.locator(".sync.synced")).to_be_visible()
        page.screenshot(path=f"{shots}/report.png")
        with page.expect_download(timeout=20000) as dl:
            page.get_by_role("button", name="Download Word").click()
        dl.value.save_as(f"{shots}/smoke_report.docx")
        # preview of the PDF: A4 pages with the same content, printable on its own
        page.get_by_role("button", name="Preview PDF").click()
        pv = page.locator(".rpv")
        expect(pv.locator(".rpage").first).to_contain_text("Laporan perkembangan")
        expect(pv.locator(".rpage", has_text="Sudah meminta secara mandiri.").locator(".rp-chart svg")).to_be_visible()
        assert pv.locator(".rpage").count() >= 3
        page.screenshot(path=f"{shots}/report-preview.png")
        page.emulate_media(media="print")
        assert page.evaluate("getComputedStyle(document.getElementById('root')).display") == "none" and pv.locator(".rpv-bar").is_hidden()
        page.pdf(path=f"{shots}/report-preview.pdf", format="A4", print_background=True)
        page.emulate_media(media="screen")
        page.get_by_role("button", name="Close preview").click()
        expect(page.locator(".rpv")).to_have_count(0)

        # bad signal: keep typing, reload the page, nothing is lost, then it syncs
        page.evaluate("sessionStorage.setItem('__offline', '1')")
        page.locator(".rail-item", has_text="Opening").click()
        page.get_by_label("Opening").fill("Ditulis saat sinyal hilang.")
        page.locator(".rail-item", has_text="Tacting warna").click()
        page.get_by_label("Notes for parents").fill("Catatan kedua tanpa sinyal.")
        expect(page.locator(".sync.offline")).to_be_visible(timeout=8000)
        rep = page.evaluate("JSON.parse(JSON.stringify(window.__db.reports))")
        assert len(rep) == 1 and "sinyal hilang" not in rep[0]["body"]["intro"], "server must not have the offline text yet"
        report_url = page.url
        page.reload()                       # still no signal after reopening the page
        page.locator(".rail-item", has_text="Opening").click()
        expect(page.get_by_label("Opening")).to_have_value("Ditulis saat sinyal hilang.")
        expect(page.get_by_text("No signal right now")).to_be_visible()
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
        page.locator(".tabs a", has_text="Binder").click()
        page.get_by_role("button", name="Add from databank").click()
        expect(page.locator(".bank-cats button", has_text="Manding")).to_contain_text("2")
        expect(page.locator(".bank-h", has_text="Requesting actions")).to_be_visible()
        page.screenshot(path=f"{shots}/databank.png")
        page.locator(".bank-h", has_text="Requesting actions").get_by_text("Select all").click()
        page.locator(".bank-cats button", has_text="Tacting").click()
        page.get_by_text("Tact color: red").click()
        expect(page.get_by_label("Teach right away (In acquisition)")).to_be_checked()
        page.get_by_label("Teach right away (In acquisition)").uncheck()
        page.get_by_role("button", name="Add 3 target").click()
        expect(page.locator(".item", has_text="Tact color: red")).to_be_visible()
        assert page.evaluate("window.__db.targets.filter(t => ['Mand for help','Mand for more','Tact color: red'].includes(t.title) && t.status === 'pending').length") == 3
        # a waiting target starts being taught with one tap
        page.get_by_label("Status Tact color: red").select_option("in_acquisition")
        page.wait_for_function("window.__db.targets.find(t => t.title === 'Tact color: red').status === 'in_acquisition'")
        assert page.evaluate("!!window.__db.targets.find(t => t.title === 'Tact color: red').introduced_at")

        # client list shows the client; Pustaka + Tim load
        page.goto("http://localhost:5199/#/clients")
        expect(page.locator(".person", has_text="Klien Uji")).to_contain_text("8 programs running")
        page.screenshot(path=f"{shots}/clients.png")
        for path, text in [("/repo/curricula", "Curricula"), ("/repo/prompts", "Prompting"), ("/repo/behaviors", "Problem behavior codes"), ("/team", "Staff & access")]:
            page.goto(f"http://localhost:5199/#{path}")
            expect(page.get_by_role("heading", name=text)).to_be_visible()

        # a brand-new client is guided to Program instead of hitting an error
        page.goto("http://localhost:5199/#/clients")
        page.get_by_role("button", name="Add client").click()
        page.get_by_label("Full name").fill("Klien Baru")
        page.get_by_role("button", name="Save").click()
        page.locator(".tabs a", has_text="Sessions").click()
        expect(page.get_by_text("This client has no program yet")).to_be_visible()
        expect(page.get_by_role("button", name="Start session")).to_have_count(0)
        page.get_by_role("button", name="Choose programs first").click()
        page.get_by_role("button", name="Add from databank").click()
        page.get_by_text("Mand for help").click()
        page.get_by_role("button", name="Add 1 target").click()
        page.get_by_role("button", name="Start session").click()
        skip_probes(page)
        expect(page.locator(".rail-item", has_text="Mand for help")).to_be_visible()
        page.get_by_role("button", name="Leave session").click()

        # Pustaka > Databank: one tab per curriculum on the left
        page.goto("http://localhost:5199/#/repo/databank")
        expect(page.locator(".lib-tabs a.on")).to_contain_text("Manding")
        expect(page.locator(".lib-main")).to_contain_text("Mand for help")
        page.locator(".lib-tabs a", has_text="Tacting").click()
        expect(page.locator(".lib-main h2")).to_contain_text("Tacting (1)")
        expect(page.locator(".lib-main")).to_contain_text("Tact color: red")
        expect(page.locator(".lib-main")).not_to_contain_text("Mand for help")
        page.get_by_placeholder("Search all curricula").fill("mand")
        expect(page.locator(".lib-main h2")).to_contain_text("Search results (2)")
        page.get_by_placeholder("Search all curricula").fill("")
        page.screenshot(path=f"{shots}/library.png")
        # a new databank target with a slightly different name is caught before it is saved
        n0 = page.evaluate("window.__db.databank_targets.length")
        page.get_by_role("button", name=re.compile("New target|Add target")).first.click()
        page.locator(".modal").get_by_label("Title").fill("manding - help")
        expect(page.locator(".alike")).to_contain_text("Mand for help")
        expect(page.locator(".alike")).to_contain_text("very similar")
        page.locator(".modal").get_by_role("button", name="Save").click()
        expect(page.locator(".alike.warn")).to_contain_text("create anyway")
        assert page.evaluate("window.__db.databank_targets.length") == n0
        page.screenshot(path=f"{shots}/databank-duplicate.png")
        page.locator(".alike").get_by_role("button", name="Use this one").first.click()
        expect(page.locator(".modal")).to_have_count(0)

        # phone width: session screen still usable
        page.set_viewport_size({"width": 390, "height": 800})
        page.goto("http://localhost:5199/#/clients")
        page.locator(".person", has_text="Klien Uji").click()
        page.get_by_role("button", name="Start session").click()
        skip_probes(page)
        expect(page.locator(".rail-item").first).to_be_visible()
        page.locator(".rail-item", has_text="Tacting warna").click()
        page.screenshot(path=f"{shots}/phone.png")
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "horizontal page scroll on phone"

        # session with bad signal: taps survive a reload and reach the server later
        page.evaluate("sessionStorage.setItem('__offline', '1')")
        page.get_by_role("button", name="Correct", exact=True).click()
        page.get_by_role("button", name="Correct", exact=True).click()
        page.get_by_placeholder("Comment for this target").fill("Ditulis tanpa sinyal")
        expect(page.get_by_text("Signal lost")).to_be_visible(timeout=8000)
        page.reload()
        page.evaluate("sessionStorage.removeItem('__offline')")
        page.reload()
        page.locator(".rail-item", has_text="Tacting warna").click()
        expect(page.get_by_placeholder("Comment for this target")).to_have_value("Ditulis tanpa sinyal")
        expect(page.locator(".sess-top .sub")).to_contain_text("Saved", timeout=8000)
        page.wait_for_function("window.__db.session_entries.some(e => e.comment === 'Ditulis tanpa sinyal' && e.data.trials && e.data.trials.length === 2)", timeout=8000)
        print("offline session scenario ok")
        page.set_viewport_size({"width": 390, "height": 800})
        page.goto(report_url)
        page.screenshot(path=f"{shots}/report-phone.png")
        # grouped target: one goal, several items, each recorded on its own; then the board view
        page.set_viewport_size({"width": 1280, "height": 900})
        page.goto("http://localhost:5199/#/clients")
        page.locator(".person", has_text="Klien Baru").click()
        page.locator(".tabs a", has_text="Binder").click()
        page.get_by_role("button", name="Add target").click()
        page.get_by_label("Title").fill("Identify action")
        page.get_by_label("Data collection method").select_option("trial")
        page.locator(".modal").get_by_label("Status").select_option("in_acquisition")
        page.get_by_text("Grouped target: several items").click()
        page.get_by_label("Items in the group, one per line").fill("tidur\nberdiri\nduduk")
        page.get_by_role("button", name="Save").click()
        expect(page.locator(".tgroup", has_text="Identify action")).to_contain_text("group, 3 item")
        expect(page.locator(".tgroup .item.sub")).to_have_count(3)
        g = page.evaluate("window.__db.targets.find(t => t.title === 'Identify action')")
        assert g["kind"] == "group" and page.evaluate("window.__db.targets.filter(t => t.group_id === '%s' && t.status === 'in_acquisition').length" % g["id"]) == 3
        page.locator(".tgroup .item", has_text="Identify action").first.locator("b").first.click()
        page.get_by_placeholder("Add items, separated by commas").fill("menangis, mandi")
        page.get_by_role("button", name="Add item").click()
        expect(page.locator(".tgroup .item.sub")).to_have_count(5)
        # board view: all targets visible, the group as one card holding its items
        page.get_by_role("button", name="Continue session").click()
        skip_probes(page)
        page.get_by_role("button", name="Add target").click()
        page.locator(".modal .item", has_text="Identify action: tidur").click()
        page.get_by_role("button", name="Add target").click()
        page.locator(".modal .item", has_text="Identify action: duduk").click()
        page.get_by_role("button", name="Board").click()
        skip_probes(page)
        solo = page.locator(".bcard", has_text="Mand for help")
        solo.get_by_role("button", name="Correct, 0", exact=True).click()
        solo.get_by_role("button", name="Correct, 1", exact=True).click()
        solo.get_by_role("button", name="Incorrect, 0").click()
        solo.get_by_role("button", name="Decrease Incorrect").click()          # the bar under a tile takes one back
        expect(solo.locator(".bcard-res")).to_have_text("100% (2/2)")
        grp = page.locator(".bcard", has_text="Identify action")
        expect(grp.locator(".pager button")).to_have_count(2)
        expect(grp.locator(".bcard-item")).to_contain_text("tidur")
        grp.get_by_role("button", name="Correct, 0", exact=True).click()
        grp.get_by_role("button", name="Correct, 1", exact=True).click()
        expect(grp.locator(".bcard-res")).to_have_text("100% (2/2)")
        grp.get_by_role("button", name="Next item").click()
        expect(grp.locator(".bcard-item")).to_contain_text("duduk")
        grp.get_by_label("Record Identify action: duduk").uncheck(force=True)
        expect(grp).to_contain_text("Skipped this session")
        solo.get_by_role("button", name="Comment Mand for help").click()
        solo.get_by_placeholder("Comment for this target").fill("Butuh jeda")
        page.get_by_role("tab", name="Comments").click()
        expect(page.get_by_label("Mand for help")).to_have_value("Butuh jeda")
        page.get_by_role("tab", name="Target").click()
        page.get_by_role("button", name="Activity").click()
        expect(page.locator(".modal")).to_contain_text("Mand for help: Incorrect −1")
        page.get_by_role("button", name="Close").click()
        page.wait_for_function("window.__db.session_entries.some(e => e.data.trials && e.data.trials.length === 2 && window.__db.targets.find(t => t.id === e.target_id).title === 'tidur')")
        page.screenshot(path=f"{shots}/board-view.png")
        page.set_viewport_size({"width": 390, "height": 800}); page.screenshot(path=f"{shots}/board-view-phone.png")
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "board scrolls sideways on phone"
        page.set_viewport_size({"width": 1280, "height": 900})
        page.get_by_role("button", name="Focus").click()
        expect(page.locator(".rail-item", has_text="Identify action: tidur")).to_be_visible()
        print("grouped target and board view ok")

        # ── assessment -> priority program (supervisor) -> target (therapist) -> binder ──
        base = "http://localhost:5199/#"
        cid0 = page.evaluate("window.__db.clients.find(c => c.full_name === 'Klien Uji').id")
        page.goto(f"{base}/clients/{cid0}/assessment")
        expect(page.get_by_text("No assessments linked")).to_be_visible()
        page.get_by_role("button", name="Link assessment").click()
        expect(page.locator(".modal .item")).to_have_count(1)                      # the OT assessment is not offered
        page.locator(".modal").get_by_role("button", name="Link", exact=True).click()
        page.get_by_role("button", name="Close").click()
        expect(page.locator("table.t", has_text="VB-MAPP")).to_contain_text("96.5 / 170")
        page.get_by_role("button", name="Create priority program").click()
        page.get_by_label("Based on assessment").select_option("a1")
        page.get_by_label("Summary of interview and assessment results").fill("Ringkasan uji.")
        page.get_by_role("button", name="Add from databank").click()
        for t in ("Mand for more", "Mand for help"): page.locator(".modal").get_by_text(t, exact=True).click()
        page.locator(".bank-cats").get_by_role("button", name=re.compile("Tacting")).click()
        page.locator(".modal").get_by_text("Tact color: red", exact=True).click()
        page.get_by_role("button", name="Add 3 target").click()
        expect(page.get_by_label("Goal 2", exact=True)).to_have_value("Klien akan meminta tambah")
        expect(page.get_by_label("Goal category 2")).to_have_value("Manding: Requesting actions")
        page.get_by_label("Goal note 2").fill("turunkan bila belum mampu")
        page.get_by_role("button", name="Save and publish for therapists").click()
        expect(page.locator(".pprog")).to_contain_text("Published")
        expect(page.locator(".pprog")).to_contain_text("3 goals, 0 already in the program")
        with page.expect_download(timeout=20000) as dl:
            page.locator(".pprog").get_by_role("button", name="Download Word").click()
        dl.value.save_as(f"{shots}/smoke_priority.docx")
        page.screenshot(path=f"{shots}/assessment.png", full_page=True)
        page.locator(".pprog").get_by_role("button", name="Open program").click()
        # the binder program is generated from the priority program: one Pending row per goal, nothing retyped
        page.wait_for_function("window.__db.targets.filter(t => t.priority_item_id && t.status === 'pending').length === 3")
        # the row is compact; the binder columns are filled in after opening it
        more = page.locator(".trow", has=page.get_by_label("Status Mand for more")).filter(has_not_text="Outside priority")
        expect(more.locator(".plan")).to_have_count(0)
        more.locator(".item.prow b").first.click()
        expect(more.get_by_label("Notes Mand for more")).to_have_value("turunkan bila belum mampu")
        more.get_by_label("Prompt hierarchy Mand for more").select_option("Most to least")
        more.get_by_label("Expected completion Mand for more").fill("2027-02")
        page.wait_for_function("window.__db.targets.some(t => t.title === 'Mand for more' && t.priority_item_id && t.expected_month === '2027-02-01')")
        more.locator(".item.prow").get_by_label("Status Mand for more").select_option("in_acquisition")
        page.wait_for_function("window.__db.targets.filter(t => t.title === 'Mand for more' && t.priority_item_id && t.status === 'in_acquisition' && t.prompt_hierarchy === 'Most to least').length === 1")
        own = lambda title: page.locator(".item.prow", has_text=title).filter(has_not_text="Outside priority")
        # probe: all correct completes the program, with no teaching and no maintenance, and it leaves the working list
        own("Mand for help").get_by_role("button", name="Probe", exact=True).click()
        for k in (1, 2, 3): page.get_by_label(f"Mand for help, trial {k}: empty").click()
        expect(own("Mand for help")).to_contain_text("Probe pending")         # probe status is its own tag
        page.get_by_role("button", name="Probe out: mark mastered").click()   # probe out = mastered, no question asked
        expect(own("Mand for help")).to_contain_text("Probe out")
        expect(own("Mand for help")).to_contain_text("Mastered")
        t = page.evaluate("window.__db.targets.find(t => t.title === 'Mand for help' && t.priority_item_id)")
        assert t["status"] == "mastered" and t["maintenance"]["enabled"] is False and t["maintenance"]["probe_out"] is True, t
        # several items: the ones the child cannot do go In acquisition
        own("Tact color: red").get_by_role("button", name="Probe", exact=True).click()
        page.get_by_label("Add items, one per line").fill("Tact color: blue\nTact color: green")
        page.locator(".modal").get_by_role("button", name="Add", exact=True).click()
        for k in (1, 2, 3): page.get_by_label(f"Tact color: red, trial {k}: empty").click()
        for k in (1, 2, 3):
            page.get_by_label(f"Tact color: green, trial {k}: empty").click(); page.get_by_label(f"Tact color: green, trial {k}: Yes").click()
        page.get_by_label("Tact color: blue, trial 1: empty").click(); page.get_by_label("Tact color: blue, trial 2: empty").click()
        page.get_by_role("button", name="Save, continue later").click()          # an unfinished probe can be resumed
        own("Tact color: red").get_by_role("button", name="Continue probe").click()
        page.get_by_label("Tact color: blue, trial 3: empty").click(); page.get_by_label("Tact color: blue, trial 3: Yes").click()
        page.screenshot(path=f"{shots}/probe-goal.png")
        page.get_by_role("button", name="Start teaching (2 item)").click()
        page.wait_for_function("window.__db.targets.some(t => t.kind === 'group' && t.title === 'Tact color: red' && t.priority_item_id)")
        kids = page.evaluate("(() => { const g = window.__db.targets.find(t => t.kind === 'group' && t.title === 'Tact color: red' && t.priority_item_id); return window.__db.targets.filter(t => t.group_id === g.id).map(t => t.title + '|' + t.status).sort(); })()")
        assert kids == ["Tact color: blue|in_acquisition", "Tact color: green|in_acquisition"], kids
        expect(page.locator(".item", has_text="Tantrum").first).to_contain_text("Outside priority")
        page.screenshot(path=f"{shots}/program-binder.png", full_page=True)
        expect(own("Mand for help")).to_contain_text("Probe out")
        page.get_by_role("button", name="Probe history").click()
        # ad-hoc probe: the items that failed become a grouped target
        page.get_by_role("button", name="New probe").click()
        page.get_by_label("What is probed").fill("Tacting noun verb")
        page.get_by_label("Items, one per line (leave empty for a concept without items)").fill("makan nasi\npegang kepala")
        page.get_by_role("button", name="Create probe").click()
        for k in (1, 2, 3): page.get_by_label(f"makan nasi, trial {k}: empty").click()
        page.get_by_label("pegang kepala, trial 1: empty").click(); page.get_by_label("pegang kepala, trial 1: Yes").click()
        for k in (2, 3): page.get_by_label(f"pegang kepala, trial {k}: empty").click()
        expect(page.locator(".card", has_text="Tacting noun verb").locator(".pill")).to_have_text("PROBE-IN")
        expect(page.locator("tr", has_text="makan nasi")).to_contain_text("Can already do")
        page.screenshot(path=f"{shots}/binder-probe.png", full_page=True)
        page.get_by_role("button", name="Make target (1)").click()
        expect(page.get_by_label("Items in the group, one per line")).to_have_value("pegang kepala")
        page.get_by_role("button", name="Save").click()
        expect(page.locator(".tgroup", has_text="Tacting noun verb")).to_contain_text("group, 1 item")
        # binder parts 2 and 4
        page.goto(f"{base}/clients/{cid0}/binder/caregiver")
        expect(page.get_by_text("Next training due by")).to_be_visible()      # admitted today: first one due in 2 weeks
        page.get_by_role("button", name="Add training").click()
        page.get_by_label("Objective (fill in with the target)").fill("Manding di rumah")
        page.get_by_label("Specifics to teach the parent, one per line").fill("Tunggu 3 detik\nBeri benda setelah anak meminta")
        page.get_by_role("button", name="Save").click()
        cg = page.locator(".list.cg .trow", has_text="Manding di rumah")
        expect(cg).to_contain_text("0 of 2 specifics independent")          # objective row, already open after saving
        expect(cg.locator(".cgl li")).to_have_count(2)
        for _ in range(2): cg.get_by_role("button", name=re.compile("^Tunggu 3 detik")).click()      # taught, then independent
        expect(cg).to_contain_text("1 of 2 specifics independent")
        for _ in range(2): cg.get_by_role("button", name=re.compile("^Beri benda")).click()
        expect(cg).to_contain_text("Met")                                    # every specific independent: objective met
        page.wait_for_function("window.__db.caregiver_trainings.some(r => r.date_met && r.specifics.every(x => x.status === 'done'))")
        cg.locator(".item.prow b").click()                                   # collapses
        expect(cg.locator(".cgl")).to_have_count(0)
        expect(page.get_by_text("Next training due by")).to_be_visible()
        expect(page.locator(".subnav")).not_to_contain_text("Session schedule")
        # binder part 3: a maintenance check is three probes; a pass moves the target along the schedule
        m = page.evaluate("(() => { const t = window.__db.targets.find(t => t.status === 'mastered' && t.client_id === '%s'); return t && { id: t.id, title: t.title, m: t.maintenance }; })()" % cid0)
        assert m and m["m"]["enabled"] and m["m"]["step"] == 0 and m["m"]["next_due"], m
        page.goto(f"{base}/clients/{cid0}/overview")
        page.get_by_role("button", name="Continue session").click()
        skip_probes(page)
        page.get_by_role("button", name="Add target").click()
        page.locator(".modal .item", has_text=m["title"]).first.click()
        # maintenance comes first in the list, says when it was due, and cannot be left undone without a reason
        expect(page.locator(".rail-item").first).to_contain_text(m["title"])
        page.locator(".rail-item", has_text=m["title"]).click()
        expect(page.locator(".focus .mnote")).to_contain_text("Extra check")
        page.get_by_role("button", name="Board").click()
        expect(page.locator(".board > *").first).to_contain_text("Maintenance checks (1)")
        page.get_by_role("button", name="End session").click()
        page.get_by_role("button", name="Save and end session").click()
        expect(page.locator(".modal .err")).to_contain_text("Choose a reason")
        page.locator(".modal").get_by_label(re.compile("^Why was")).select_option("No time left")
        page.wait_for_function("window.__db.session_entries.some(e => e.data && e.data.skip_reason === 'No time left')")
        page.locator(".modal").get_by_role("button", name="Close").click()
        page.get_by_role("button", name="Focus").click()
        page.locator(".rail-item", has_text=m["title"]).click()
        for _ in range(3): page.get_by_role("button", name="Probe correct", exact=True).click()
        expect(page.locator(".focus-result")).to_contain_text("3 of 3 probes correct, criteria met")
        page.get_by_role("button", name="End session").click()
        expect(page.locator(".modal tr", has_text=m["title"])).to_contain_text("Passed: next check")   # says what happens next
        page.get_by_role("button", name="Save and end session").click()
        expect(page.locator(".hero")).to_be_visible()
        after = page.evaluate("window.__db.targets.find(t => t.id === '%s').maintenance" % m["id"])
        assert after["step"] == 1 and after["last_result"] == "pass", after
        page.goto(f"{base}/clients/{cid0}/binder/maintenance")
        mrow = page.locator("table.binder tr", has_text=m["title"])
        expect(mrow.locator(".mchip.pass")).to_have_count(1)
        expect(mrow).to_contain_text("Once a week")
        page.screenshot(path=f"{shots}/binder-maintenance.png", full_page=True)
        print("assessment, priority program and binder ok")

        # ── intake: register a child, upload the two Fillout forms, link an assessment, start therapy ──
        import tempfile, os
        pdf = os.path.join(tempfile.mkdtemp(), "registrasi.pdf"); open(pdf, "wb").write(b"%PDF-1.4 test")
        page.goto(f"{base}/intake")
        expect(page.get_by_role("heading", name="Assessment", exact=True)).to_be_visible()
        expect(page.locator("table.t")).to_contain_text("VB-MAPP round 1")              # history already shows the linked assessment
        page.get_by_role("button", name="Register child").click()
        page.get_by_label("Full name").fill("Anak Intake")
        expect(page.locator(".modal").get_by_label("Status")).to_have_value("pending")
        page.get_by_role("button", name="Save").click()
        expect(page.get_by_text("This child is still being assessed")).to_be_visible()
        for kind, title in (("Registration form", "Upload registration form"), ("Reinforcer survey", "Upload reinforcer survey")):
            page.locator(".doc", has_text=kind).get_by_role("button", name="Upload").click()
            page.get_by_label("File (PDF, image, Word or Excel, 15 MB maximum)").set_input_files(pdf)
            page.locator(".modal").get_by_role("button", name="Upload").click()
            expect(page.locator(".doc.ok", has_text=kind)).to_be_visible()
        assert page.evaluate("window.__db.client_documents.length") == 2
        # fill a VB-MAPP inside the app: prefilled, survives a reload, saves against the child
        page.get_by_role("button", name="New VB-MAPP").click()
        expect(page.get_by_role("heading", name="VB-MAPP", exact=True)).to_be_visible()
        expect(page.locator("input").first).to_have_value("Anak Intake")
        page.get_by_role("button", name=re.compile("Mulai Asesmen")).click()
        page.locator("input[type=number]").first.fill("10")   # a count that meets the full criterion
        page.reload()
        page.get_by_role("button", name=re.compile("Rekap")).click()
        page.screenshot(path=f"{shots}/vbmapp-rekap.png", full_page=True)
        before = page.evaluate("window.__db.assessments.length")
        page.get_by_role("button", name=re.compile("Simpan|Submit|Kirim")).last.click()
        expect(page.get_by_text("This child is still being assessed")).to_be_visible(timeout=30000)
        row = page.evaluate("window.__db.assessments[window.__db.assessments.length - 1]")
        cid = page.evaluate("window.__db.clients.find(c => c.full_name === 'Anak Intake').id")
        assert page.evaluate("window.__db.assessments.length") == before + 1 and row["client_id"] == cid and row["type"] == "VBMAPP" and row["total_score"] == 1, row
        expect(page.locator("table.t").filter(has_text="VB-MAPP")).to_be_visible()
        page.get_by_role("button", name="New ABLLS-R").click()
        expect(page.get_by_role("heading", name="ABLLS-R", exact=True)).to_be_visible()
        expect(page.locator("input").first).to_have_value("Anak Intake")
        page.screenshot(path=f"{shots}/ablls.png", full_page=True)
        page.go_back()
        page.goto(f"{base}/intake")
        row = page.locator(".item.intake", has_text="Anak Intake")
        expect(row.locator(".step.ok")).to_have_count(3)
        expect(page.locator("table.t")).to_contain_text("Registration form")
        page.screenshot(path=f"{shots}/intake.png", full_page=True)
        # creating an assessment: find the child by typing part of the name
        page.get_by_role("button", name="New assessment").click()
        page.get_by_label("Find child").fill("intak")
        expect(page.locator(".picker-list button")).to_have_count(1)
        page.locator(".picker-list button").click()
        expect(page.locator(".picked")).to_contain_text("Anak Intake")
        page.locator(".modal").get_by_role("button", name="Start").click()
        expect(page.get_by_role("heading", name="VB-MAPP", exact=True)).to_be_visible()
        # client list: Blüm-style status filter and table view
        page.goto(f"{base}/clients")
        nav = page.locator(".lib-tabs a")
        assert [t.split("\n")[0].strip() for t in nav.all_inner_texts()] == ["Active clients", "At risk of discharge", "Pending", "Assessment only", "Discharged clients"], nav.all_inner_texts()
        expect(nav.nth(0)).to_have_class("on")                     # opens on Active clients
        nav.nth(2).click()
        expect(page.locator(".person")).to_have_count(1)
        expect(page.locator(".person")).to_contain_text("Anak Intake")
        page.get_by_role("button", name="Table").click()
        expect(page.locator("table.t tbody tr")).to_have_count(1)
        page.screenshot(path=f"{shots}/clients-table.png", full_page=True)
        page.get_by_role("button", name="Card").click()
        page.get_by_placeholder("Search name in all statuses").fill("klien")   # search looks through every section
        expect(page.locator(".person", has_text="Klien Uji")).to_be_visible()
        page.get_by_placeholder("Search name in all statuses").fill("")
        nav.nth(0).click()
        page.screenshot(path=f"{shots}/clients-card.png", full_page=True)
        page.goto(f"{base}/intake")
        row = page.locator(".item.intake", has_text="Anak Intake")
        row.get_by_role("button", name="Start therapy").click()
        expect(page.locator(".item.intake", has_text="Anak Intake")).to_have_count(0)
        assert page.evaluate("window.__db.clients.find(c => c.full_name === 'Anak Intake').status") == "active"
        print("intake ok")

        # every main screen at phone, tablet (portrait + landscape) and desktop width: no sideways page scroll
        cid = page.evaluate("window.__db.clients[0].id"); sid = page.evaluate("window.__db.sessions.find(s => s.status === 'in_progress').id")
        rid = page.evaluate("window.__db.reports[0].id")
        screens = {"intake": "/intake", "clients": "/clients", "overview": f"/clients/{cid}/overview", "program": f"/clients/{cid}/program", "assessment": f"/clients/{cid}/assessment",
                   "binder": f"/clients/{cid}/binder", "binder-m": f"/clients/{cid}/binder/maintenance", "binder-p": f"/clients/{cid}/binder/probe", "sessions": f"/clients/{cid}/sessions",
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
            page.get_by_role("button", name="Add from databank").click()
            expect(page.locator(".bank-cats button").first).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth - window.innerWidth") <= 0, f"databank picker at {label}"
            page.screenshot(path=f"{shots}/{label}-picker.png")
        print("responsive check ok: phone, tablet, tablet-wide, desktop")
        # team: an admin adds an assessor
        page.goto("http://localhost:5199/#/team")
        page.get_by_role("button", name="Add user").click()
        page.get_by_label("Full name").fill("Asesor Uji")
        page.get_by_label("Email").fill("asesor@test")
        page.locator(".modal select").select_option("assessor")
        page.get_by_label("Temporary password").fill("rahasia123")
        page.get_by_role("button", name="Create user").click()
        expect(page.get_by_role("cell", name="Asesor Uji")).to_be_visible()
        expect(page.get_by_label("Role of Asesor Uji")).to_have_value("assessor")
        print("team ok: admin added an assessor")
        # access rules: a therapist never sees assessment-only children; discharged files list for all but open only after a session
        tp = b.new_page(viewport={"width": 1280, "height": 900})
        tp.route("**/fonts.googleapis.com/**", lambda r: r.fulfill(status=200, content_type="text/css", body=""))
        tp.goto("http://localhost:5199/?as=therapist#/clients")
        expect(tp.get_by_role("heading", name="Clients", exact=True)).to_be_visible()
        expect(tp.locator(".lib-tabs a", has_text="Assessment only")).to_have_count(0)
        tp.get_by_placeholder("Search name in all statuses").fill("Anak")
        expect(tp.get_by_text("Aktif Anak")).to_be_visible()
        expect(tp.get_by_text("Asesmen Anak")).to_have_count(0)
        tp.get_by_placeholder("Search name in all statuses").fill("Lulus")
        expect(tp.get_by_text("Lulus Tanpa Sesi")).to_be_visible()          # still in the list
        tp.get_by_text("Lulus Tanpa Sesi").click()
        expect(tp.get_by_text("file is closed")).to_be_visible()
        assert "/clients/k4" not in tp.url, "therapist opened a discharged child with no session"
        tp.goto("http://localhost:5199/?as=therapist#/clients/k4/overview")  # typed address is blocked too
        expect(tp.get_by_role("heading", name="This file is closed")).to_be_visible()
        tp.goto("http://localhost:5199/?as=therapist#/clients")
        tp.get_by_placeholder("Search name in all statuses").fill("Lulus Dengan")
        tp.get_by_text("Lulus Dengan Sesi").click()
        expect(tp.get_by_role("heading", name="Lulus Dengan Sesi")).to_be_visible()
        tp.goto("http://localhost:5199/?as=therapist#/team")
        expect(tp.get_by_role("heading", name="Staff & access")).to_be_visible()
        expect(tp.get_by_role("button", name="Add user")).to_have_count(0)
        print("access rules ok: assessment-only hidden, discharged gated by sessions")
        b.close()
    if errors:
        print("BROWSER ERRORS:"); [print(" ", e) for e in errors]; sys.exit(1)
    print("smoke test passed, no console errors")
finally:
    srv.terminate()
