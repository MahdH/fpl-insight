import { $, esc, xp, setText, setImage, hiRes, countUp, fill, reveal, toast, initChrome, loadSeasonLabel } from "./ui.js";

initChrome();
reveal();
loadSeasonLabel();
loadDashboard();

async function getJSON(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`${path} responded ${res.status}`);
    return res.json();
}

// Each endpoint renders independently, so one slow or failing call never blanks the others.
async function loadDashboard() {
    const sections = [
        ["/api/top-picks", (d) => populateTopPicks(d.top_picks)],
        ["/api/risk-alerts", (d) => populateRiskAlert(d.alert)],
        ["/api/target-fixture", (d) => populateFixture(d.target_fixture)],
        ["/api/top-performers", (d) => populatePerformers(d.top_performers)],
    ];

    const results = await Promise.allSettled(sections.map(async ([path, render]) => render(await getJSON(path))));

    const failed = results.filter((r) => r.status === "rejected");
    failed.forEach((r) => console.error("Dashboard Engine Error:", r.reason));
    if (failed.length) toast("Couldn't load some live data. Pull to refresh and try again.");

    clearSkeletons();
}

// Anything still shimmering after loading (error or empty data) becomes a quiet dash.
function clearSkeletons() {
    document.querySelectorAll("main .skel").forEach((el) => {
        if (el.hasAttribute("aria-hidden")) return;
        el.textContent = "—";
        el.classList.remove("skel");
    });
    const list = $("performers-container");
    if (list?.getAttribute("aria-busy") === "true") {
        list.innerHTML = `<li class="state-msg">Performance data isn't available right now.</li>`;
        list.setAttribute("aria-busy", "false");
    }
}

// "9 pts in GW18 · 2 goals" next to a few small bars for the three gameweeks before: just enough to
// show he's in form, without turning the card into a stats table.
function lastGameweekHTML(form) {
    if (!form) return "";
    const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
    const detail = [form.goals && plural(form.goals, "goal"), form.assists && plural(form.assists, "assist")].filter(Boolean);
    const line = form.minutes === 0 ? `Didn't play in GW${form.gameweek}` : `<b>${esc(plural(form.points, "pt"))}</b> in GW${esc(form.gameweek)}`;
    const peak = Math.max(8, ...form.recent.map((r) => r.points));
    const bars = form.recent
        .map((r) => `<i style="--h: ${Math.max(14, Math.round((Math.max(r.points, 0) / peak) * 100))}%" title="GW${esc(r.gameweek)}: ${esc(r.points)} pts"></i>`)
        .join("");
    const trail = form.recent.map((r) => `GW${r.gameweek} ${r.points}`).join(", ");
    return `<span class="last__text">${line}${detail.length ? ` · ${esc(detail.join(", "))}` : ""}</span>
        <span class="last__bars" role="img" aria-label="Points in recent gameweeks: ${esc(trail)}">${bars}</span>`;
}

function showLastGameweek(id, form) {
    const el = $(id);
    if (!el || !form) return;
    el.innerHTML = lastGameweekHTML(form);
    el.hidden = false;
}

function populateTopPicks(data) {
    if (!data || data.length < 3) return;
    const [first, second, third] = data;

    const hero = $("pick-0-img");
    hero.alt = first.name;
    setImage(hero, [hiRes(first.image_url), first.image_url]);
    setText("pick-0-name", first.name);
    setText("pick-0-sub", `FWD • ${first.price}`);
    countUp("pick-0-index", xp(first.custom_index));
    countUp("pick-0-proj", first.projected_points);
    countUp("pick-0-own", first.ownership_percent);
    showLastGameweek("pick-0-last", first.last_gameweek);

    [second, third].forEach((pick, i) => {
        const n = i + 1;
        setImage(`pick-${n}-img`, [pick.image_url]);
        setText(`pick-${n}-name`, pick.name);
        countUp(`pick-${n}-index`, xp(pick.custom_index));
        showLastGameweek(`pick-${n}-last`, pick.last_gameweek);
        fill(`pick-${n}-bar`, (pick.custom_index / first.custom_index) * 100);
    });
}

function populateRiskAlert(data) {
    const card = $("risk-name").closest(".risk");

    if (!data) {
        setText("risk-name", "No alerts");
        setText("risk-reason", "Squad is healthy");
        card.querySelector(".avatar").hidden = true;
        $("risk-foot").hidden = true;
        return;
    }

    // A 75% doubt isn't an injury crisis, so the card stays calm for it and goes red only when he's
    // unlikely to play.
    card.dataset.severity = data.severity || "out";
    if (data.label) setText("risk-label", data.label);

    setImage("risk-img", [data.image_url]);
    setText("risk-name", data.name);
    setText("risk-reason", data.headline || data.reason);

    if (data.advice) {
        setText("risk-advice", data.advice);
        $("risk-advice").hidden = false;
    }
    if (data.context) {
        setText("risk-context", data.context);
        $("risk-context").hidden = false;
    }

    const chance = parseFloat(data.chance);
    countUp("risk-chance", String(chance));
    fill("risk-gauge", chance);

    if (data.ownership) {
        const chip = document.createElement("span");
        chip.className = "chip chip--sm risk__chip";
        chip.textContent = `${data.ownership} owned`;
        $("risk-reason").after(chip);
    }
}

function populateFixture(data) {
    if (!data) return;

    const [home, away] = String(data.match).split(" vs ");
    const match = $("fixture-match");
    match.classList.remove("skel");
    match.innerHTML = away ? `${esc(home)}<span>vs</span>${esc(away)}` : esc(data.match);

    const edge = data.team ? ` · ${data.team} xG ${data.expected_goals}` : "";
    setText("fixture-diff", `Difficulty ${data.difficulty}/5${edge}`);
    const dots = $("fixture-dots");
    dots.setAttribute("aria-label", `Fixture difficulty ${data.difficulty} out of 5`);
    [...dots.children].forEach((dot, i) => {
        dot.style.setProperty("--n", i);
        requestAnimationFrame(() => requestAnimationFrame(() => dot.classList.toggle("on", i < data.difficulty)));
    });
}

function populatePerformers(data) {
    const list = $("performers-container");
    if (!data || !list) return;

    list.innerHTML = data
        .map(
            (p) => `
        <li class="perf__item" data-reveal>
            <div class="perf__who">
                <span class="avatar-wrap">
                    <span class="avatar avatar--lg"><img alt="" /></span>
                    <b class="rank rank--${esc(p.rank)}">${esc(p.rank)}</b>
                </span>
                <div>
                    <p class="perf__name">${esc(p.name)}</p>
                    <p class="perf__team">${esc(p.team)}</p>
                    <p class="perf__form">Form <b>${esc(p.form)}</b></p>
                </div>
            </div>
            <div class="perf__stat">
                <p class="metric">${esc(xp(p.performance_index))}</p>
                <p class="label-sm">xP · 5 GWs</p>
            </div>
        </li>`
        )
        .join("");
    list.setAttribute("aria-busy", "false");

    const items = list.querySelectorAll(".perf__item");
    data.forEach((p, i) => {
        setImage(items[i].querySelector("img"), [p.image_url]);
        countUp(items[i].querySelector(".metric"), xp(p.performance_index));
    });
    reveal(list);
}
