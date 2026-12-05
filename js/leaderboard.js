import { firebaseConfig } from "./firebase-config.js";
import { LocalStore } from "./team-management.js";
import { initThemeToggle } from "./theme.js";
import { getCategoryStandings, millisecondsForResult } from "./leaderboard-ranking.js";
import { formatRunTime } from "./run-time.js";

const categories = ["Explorer", "Innovator", "Techies"];
const categoryDetails = {
  Explorer: { label: "Explorers" },
  Innovator: { label: "Innovators" },
  Techies: { label: "Techies" }
};
let activeCategory = "Explorer";
let categoryIndex = 0;
let teamRowIndex = 0;
let teams = [];
let results = [];
let categoryDeclarations = {};
let store = new LocalStore();
const validConfig = firebaseConfig.projectId !== "YOUR_PROJECT_ID";
const rotationIntervalMs = 3000;
initThemeToggle();

async function init() {
  document.getElementById("fullscreenBtn").addEventListener("click", () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  });
  updateCurrentTime();
  window.setInterval(updateCurrentTime, 1000);
  document.querySelectorAll("[data-leaderboard-category]").forEach(button => {
    button.addEventListener("click", () => setActiveCategory(button.dataset.leaderboardCategory));
  });
  window.setInterval(advanceRotation, rotationIntervalMs);
  if (validConfig) await initFirestore(); else initLocal();
}

async function initFirestore() {
  try {
    const [
      { initializeApp }, { getFirestore, collection, onSnapshot }
    ] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js")
    ]);
    const db = getFirestore(initializeApp(firebaseConfig));
    document.getElementById("connectionStatus").textContent = "Live updates connected";
    onSnapshot(collection(db, "teams"), snapshot => {
      teams = snapshot.docs.map(doc => ({id:doc.id,...doc.data()}));
      render();
    }, reportFirebaseError);
    onSnapshot(collection(db, "results"), snapshot => {
      results = snapshot.docs.map(doc => ({id:doc.id,...doc.data()}));
      render();
    }, reportFirebaseError);
    onSnapshot(collection(db, "categories"), snapshot => {
      categoryDeclarations = Object.fromEntries(snapshot.docs.map(doc => [doc.id, doc.data()]));
      render();
    }, reportFirebaseError);
  } catch (error) {
    document.getElementById("connectionStatus").textContent = "Live updates unavailable";
  }
}
function initLocal() {
  store.subscribe(async () => {
    teams = await store.getTeams();
    results = await store.getResults();
    categoryDeclarations = await store.getCategoryDeclarations();
    document.getElementById("connectionStatus").textContent = "Demo mode";
    render();
  });
}
function reportFirebaseError(error) {
  document.getElementById("connectionStatus").textContent = "Live updates unavailable";
}

function render() {
  const category = categoryDetails[activeCategory];
  document.getElementById("leaderboardTitle").textContent = `${category.label} Leaderboard`;
  document.getElementById("finalScoreHeading").textContent =
    activeCategory === "Explorer" ? "Combined Score" : "Best Score";
  document.querySelectorAll("[data-leaderboard-category]").forEach(button => {
    const isActive = button.dataset.leaderboardCategory === activeCategory;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
  const categoryTeams = teams.filter(team => team.category === activeCategory && team.active !== false);
  const rows = getCategoryStandings(activeCategory, teams, results);
  const declaredTeamIds = Array.isArray(categoryDeclarations[activeCategory]?.declaredTeamIds)
    ? categoryDeclarations[activeCategory].declaredTeamIds
    : [];
  const participated = rows.filter(row => row.r1 || row.r2).length;
  document.getElementById("registeredCount").textContent = categoryTeams.length;
  document.getElementById("participatedCount").textContent = participated;
  document.getElementById("pendingCount").textContent = categoryTeams.length - participated;
  document.getElementById("leaderboardBody").innerHTML = rows.length ? rows.map((row,index) => `
    <tr data-team-row="${index}" class="${[
      index === teamRowIndex ? "current-team" : "",
      ["podium-gold", "podium-silver", "podium-bronze"][declaredTeamIds.indexOf(row.team.id)] || ""
    ].filter(Boolean).join(" ")}">
      <td><span class="rank-badge">${index+1}</span></td>
      <td><strong>${escapeHtml(row.team.name)}</strong></td>
      <td>${row.r1 ? `<span class="team-score">${row.r1.totalScore}</span>` : "—"}</td>
      <td>${row.r1 ? formatRunTime(millisecondsForResult(row.r1)) : "—"}</td>
      <td>${row.r2 ? `<span class="team-score">${row.r2.totalScore}</span>` : "—"}</td>
      <td>${row.r2 ? formatRunTime(millisecondsForResult(row.r2)) : "—"}</td>
      <td>${row.best ? `<span class="team-score">${row.rankingScore}</span>` : "—"}</td>
    </tr>`).join("") : `<tr><td colspan="7" class="muted" style="text-align:center;padding:40px">No registered teams</td></tr>`;
}
function updateCurrentTime() {
  document.getElementById("currentTime").textContent =
    new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit"});
}
function advanceRotation() {
  const rows = document.querySelectorAll("#leaderboardBody tr[data-team-row]");
  if (teamRowIndex + 1 < rows.length) {
    rows[teamRowIndex].classList.remove("current-team");
    teamRowIndex++;
    rows[teamRowIndex].classList.add("current-team");
    keepRowVisible(document.getElementById("leaderboardWrap"), rows[teamRowIndex]);
    return;
  }
  categoryIndex = (categoryIndex + 1) % categories.length;
  activeCategory = categories[categoryIndex];
  teamRowIndex = 0;
  document.getElementById("leaderboardWrap").scrollTop = 0;
  render();
}
function setActiveCategory(category) {
  const nextIndex = categories.indexOf(category);
  if (nextIndex === -1) return;
  categoryIndex = nextIndex;
  activeCategory = category;
  teamRowIndex = 0;
  document.getElementById("leaderboardWrap").scrollTop = 0;
  render();
}
function keepRowVisible(wrapper, row) {
  const wrapperRect = wrapper.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  if (rowRect.top < wrapperRect.top) {
    wrapper.scrollTop -= wrapperRect.top - rowRect.top;
  } else if (rowRect.bottom > wrapperRect.bottom) {
    wrapper.scrollTop += rowRect.bottom - wrapperRect.bottom;
  }
}
function escapeHtml(value) { const div=document.createElement("div"); div.textContent=value||""; return div.innerHTML; }
init();
