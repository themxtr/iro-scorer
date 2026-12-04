import { firebaseConfig } from "./firebase-config.js";
import { LocalStore } from "./team-management.js";
import { CATEGORIES, createScoreSheet } from "./scoring.js";
import { getCategoryStandings } from "./leaderboard-ranking.js";
import { formatRunTime, formatRunTimeInput, parseRunTime } from "./run-time.js";
import { initThemeToggle } from "./theme.js";
import { createScoresWorkbook } from "./excel-export.js";

const validConfig = firebaseConfig.projectId !== "YOUR_PROJECT_ID";
const allowedScorerEmail = "robogbangalore@gmail.com";
let db, auth, Firestore, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, localStore = new LocalStore();
let teams = [], results = [], categoryDeclarations = {}, selectedCategory = null, selectedTeam = null, selectedRound = null, pendingClearScore = null, sheetApi = null, currentTotal = 0, firestoreReady = false, localMode = false;

const $ = id => document.getElementById(id);
const categories = ["Explorer","Innovator","Techies"];
const categoryLabel = category => `${CATEGORIES[category]?.label || category} · Ages ${CATEGORIES[category]?.ages || ""}`;
initThemeToggle();

async function initFirebase() {
  if (!validConfig) { initLocal(); return; }
  try {
    const [
      appModule, authModule, firestoreModule
    ] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js"),
      import("https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js")
    ]);
    const app = appModule.initializeApp(firebaseConfig);
    auth = authModule.getAuth(app);
    GoogleAuthProvider = authModule.GoogleAuthProvider;
    signInWithPopup = authModule.signInWithPopup;
    signInWithRedirect = authModule.signInWithRedirect;
    getRedirectResult = authModule.getRedirectResult;
    signOut = authModule.signOut;
    db = firestoreModule.getFirestore(app);
    Firestore = firestoreModule;
    firestoreReady = true;
    $("connectionStatus").textContent = "Live updates connected";
    getRedirectResult(auth).catch(error => {
      $("authError").textContent = authErrorMessage(error);
      $("authDialog").showModal();
    });
    authModule.onAuthStateChanged(auth, user => {
      if (user && !isAuthorizedScorer(user)) {
        $("authStatus").textContent = "Unauthorized account";
        $("authButton").textContent = "Sign in";
        $("exportScores").disabled = true;
        $("exportScores").title = "Sign in with the authorized scorer account to download scores";
        $("authError").textContent = `No entry. Only verified ${allowedScorerEmail} is allowed.`;
        toast(`No entry. Only verified ${allowedScorerEmail} is allowed.`);
        authModule.signOut(auth).catch(() => toast("Could not sign out. Please try again."));
        return;
      }
      updateAuth(user);
    });
    firestoreModule.onSnapshot(firestoreModule.collection(db,"teams"), snap => { teams=snap.docs.map(d=>({id:d.id,...d.data()})); refreshAll(); }, reportFirebaseError);
    firestoreModule.onSnapshot(firestoreModule.collection(db,"results"), snap => { results=snap.docs.map(d=>({id:d.id,...d.data()})); refreshAll(); }, reportFirebaseError);
    firestoreModule.onSnapshot(firestoreModule.collection(db,"categories"), snap => {
      categoryDeclarations = Object.fromEntries(snap.docs.map(doc => [doc.id, doc.data()]));
      refreshDeclarationStatus();
    }, reportFirebaseError);
  } catch (error) {
    $("connectionStatus").textContent = "Live updates unavailable";
    $("authButton").disabled = true;
    toast("The scorer could not connect. Refresh the page or contact an organizer.");
  }
}
function initLocal() {
  localMode = true;
  localStore.subscribe(async () => {
    [teams, results, categoryDeclarations] = await Promise.all([
      localStore.getTeams(), localStore.getResults(), localStore.getCategoryDeclarations()
    ]);
    refreshAll();
    refreshDeclarationStatus();
  });
  $("connectionStatus").textContent = "Demo mode";
  $("authStatus").textContent = "Demo only";
  $("authButton").textContent = "Local mode";
  $("authButton").disabled = true;
  updateDeclarationControls();
}

function updateAuth(user) {
  $("authStatus").textContent = user ? `Signed in${user.email ? `: ${user.email}` : ""}` : "Not signed in";
  $("authButton").textContent = user ? "Sign out" : "Sign in";
  $("exportScores").disabled = !isAuthorizedScorer(user);
  updateDeclarationControls();
  $("exportScores").title = isAuthorizedScorer(user)
    ? "Download scores for all categories"
    : "Sign in with the authorized scorer account to download scores";
}

function isAuthorizedScorer(user) {
  return user?.email?.toLowerCase() === allowedScorerEmail && user.emailVerified;
}

async function saveTeam(team) {
  if (localMode) return localStore.saveTeam(team);
  if (!firestoreReady) throw new Error("Live data is unavailable. Team changes were not saved.");
  if (!isAuthorizedScorer(auth?.currentUser)) throw new Error(`Sign in with verified ${allowedScorerEmail} to manage teams.`);
  await Firestore.setDoc(Firestore.doc(db,"teams",team.id),team);
}
async function saveResult(result) {
  if (localMode) return localStore.saveResult(result);
  if (!firestoreReady) throw new Error("Live data is unavailable. The score was not saved.");
  if (!isAuthorizedScorer(auth?.currentUser)) throw new Error(`Sign in with verified ${allowedScorerEmail} to submit scores.`);
  await Firestore.setDoc(Firestore.doc(db,"results",result.id),result);
}

async function saveCategoryDeclarations(declarations) {
  if (localMode) return localStore.saveCategoryDeclarations(declarations);
  requireScorerAccess();
  const batch = Firestore.writeBatch(db);
  Object.entries(declarations).forEach(([category, declaration]) => {
    batch.set(Firestore.doc(db,"categories",category), declaration, { merge: true });
  });
  await batch.commit();
}

function requireScorerAccess() {
  if (!firestoreReady) throw new Error("Live data is unavailable. Nothing was changed.");
  if (!isAuthorizedScorer(auth?.currentUser)) throw new Error(`Sign in with verified ${allowedScorerEmail} to manage scores and teams.`);
}

async function getTeamScoreDocs(teamId) {
  const snapshot = await Firestore.getDocs(Firestore.query(
    Firestore.collection(db,"results"),
    Firestore.where("teamId","==",teamId)
  ));
  return snapshot.docs;
}

async function clearTeamScores(teamId, roundNumber = null) {
  if (localMode) return localStore.clearScores(teamId, roundNumber);
  requireScorerAccess();
  const scoreDocs = await getTeamScoreDocs(teamId);
  const docsToDelete = scoreDocs.filter(doc =>
    roundNumber === null || Number(doc.data().roundNumber) === Number(roundNumber));
  if (!docsToDelete.length) return 0;
  const batch = Firestore.writeBatch(db);
  docsToDelete.forEach(doc => batch.delete(doc.ref));
  await batch.commit();
  return docsToDelete.length;
}

async function deleteTeam(teamId) {
  if (localMode) return localStore.deleteTeam(teamId);
  requireScorerAccess();
  const scoreDocs = await getTeamScoreDocs(teamId);
  const batch = Firestore.writeBatch(db);
  scoreDocs.forEach(doc => batch.delete(doc.ref));
  batch.delete(Firestore.doc(db,"teams",teamId));
  await batch.commit();
  return scoreDocs.length;
}

function reportFirebaseError(error) {
  $("connectionStatus").textContent = "Live updates unavailable";
  toast("Live data is unavailable. Refresh the page or contact an organizer.");
}

document.querySelectorAll(".nav-item").forEach(button => button.addEventListener("click", () => {
  setNavigationOpen(false);
  document.querySelectorAll(".nav-item").forEach(item=>item.classList.remove("active"));
  document.querySelectorAll(".view").forEach(view=>view.classList.remove("active"));
  button.classList.add("active");
  const view=button.dataset.view;
  $(`${view}View`).classList.add("active");
  $("viewTitle").textContent = button.textContent;
}));
const sidebar = document.querySelector(".sidebar");
const menuToggle = $("menuToggle");
const setNavigationOpen = isOpen => {
  sidebar.classList.toggle("menu-open", isOpen);
  menuToggle.setAttribute("aria-expanded", String(isOpen));
  menuToggle.setAttribute("aria-label", isOpen ? "Close navigation menu" : "Open navigation menu");
};
menuToggle.addEventListener("click", () => {
  setNavigationOpen(menuToggle.getAttribute("aria-expanded") !== "true");
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") setNavigationOpen(false);
});
document.addEventListener("click", event => {
  if (sidebar.classList.contains("menu-open") && !sidebar.contains(event.target)) {
    setNavigationOpen(false);
  }
});
$("quickScore").addEventListener("click",()=>document.querySelector('[data-view="scores"]').click());
$("declareTopThree").addEventListener("click", async () => {
  if (!localMode && !isAuthorizedScorer(auth?.currentUser)) {
    return toast(`Sign in with verified ${allowedScorerEmail} to declare results.`);
  }
  const declaredAt = new Date().toISOString();
  const declarations = Object.fromEntries(categories.map(category => {
    const declaredTeamIds = getCategoryStandings(category, teams, results)
      .filter(row => row.best)
      .slice(0, 3)
      .map(row => row.team.id);
    return [category, { declaredTeamIds, declaredAt }];
  }));
  if (!categories.some(category => declarations[category].declaredTeamIds.length)) {
    return toast("Submit scores before declaring the top three.");
  }
  try {
    await saveCategoryDeclarations(declarations);
    categoryDeclarations = declarations;
    refreshDeclarationStatus();
    toast("Top three declared for all categories");
  } catch (error) {
    toast(error.code === "permission-denied"
      ? "No permission to declare results. Sign in with the authorized scorer account."
      : "Could not declare results. Please try again.");
  }
});
$("undeclareTopThree").addEventListener("click", async () => {
  if (!localMode && !isAuthorizedScorer(auth?.currentUser)) {
    return toast(`Sign in with verified ${allowedScorerEmail} to undeclare results.`);
  }
  const declarations = Object.fromEntries(categories.map(category => [
    category,
    { declaredTeamIds: [], declaredAt: null }
  ]));
  try {
    await saveCategoryDeclarations(declarations);
    categoryDeclarations = declarations;
    refreshDeclarationStatus();
    toast("Declared top three removed");
  } catch (error) {
    toast(error.code === "permission-denied"
      ? "No permission to undeclare results. Sign in with the authorized scorer account."
      : "Could not undeclare results. Please try again.");
  }
});

$("teamForm").addEventListener("submit", async event=>{
  event.preventEvent?.();
  event.preventDefault();
  const id=$("teamId").value;
  const name=$("teamName").value.trim();
  const category=$("teamCategory").value;
  if(!name)return;
  const duplicate=teams.find(team=>team.active!==false&&team.category===category&&team.name.toLowerCase()===name.toLowerCase()&&team.id!==id);
  if(duplicate)return toast("That team name already exists in this category.");
  const team=id?teams.find(item=>item.id===id):{id:crypto.randomUUID(),registeredAt:new Date().toISOString()};
  if(!team)return;
  try {
    await saveTeam({...team,name,category,active:true});
    $("teamForm").reset(); $("teamId").value=""; $("teamFormTitle").textContent="Add Team"; $("teamSubmit").textContent="Add Team"; $("teamCancel").classList.add("hidden");
    toast("Team saved");
  } catch (error) {
    toast(error.code === "permission-denied"
      ? "No permission to save this team. Sign in with the authorized scorer account."
      : "Could not save team. Please try again.");
  }
});
$("teamCancel").addEventListener("click",()=>{$("teamForm").reset();$("teamId").value="";$("teamFormTitle").textContent="Add Team";$("teamSubmit").textContent="Add Team";$("teamCancel").classList.add("hidden");});
$("teamSearch").addEventListener("input",renderTeams);

function renderTeams(){
  const search=$("teamSearch").value.trim().toLowerCase();
  $("teamCategoryCounts").innerHTML=categories.map(category=>{
    const count=teams.filter(team=>team.category===category&&team.active!==false&&(team.name||"").toLowerCase().includes(search)).length;
    return `<div class="category-count">${escapeHtml(categoryLabel(category))}: <strong>${count}</strong></div>`;
  }).join("");
  $("teamLists").innerHTML=categories.map(category=>{
    const list=teams.filter(team=>team.category===category&&team.active!==false&&(team.name||"").toLowerCase().includes(search));
    return `<div class="team-column"><h3>${escapeHtml(categoryLabel(category))} (${list.length})</h3>${list.map(team=>`
      <div class="team-row"><span>${escapeHtml(team.name)}</span><div>
      <button class="small-button" type="button" data-edit="${team.id}">Edit</button>
      <button class="small-button" type="button" data-archive="${team.id}">Archive</button>
      <button class="small-button danger" type="button" data-delete-team="${team.id}" aria-label="Delete team">Delete</button></div></div>`).join("")||'<div class="team-row muted">No teams</div>'}</div>`;
  }).join("");
  document.querySelectorAll("[data-edit]").forEach(button=>button.addEventListener("click",()=>{
    const team=teams.find(item=>item.id===button.dataset.edit); if(!team)return;
    $("teamId").value=team.id;$("teamName").value=team.name;$("teamCategory").value=team.category;$("teamFormTitle").textContent="Edit Team";$("teamSubmit").textContent="Save Changes";$("teamCancel").classList.remove("hidden");
  }));
  document.querySelectorAll("[data-archive]").forEach(button=>button.addEventListener("click",async()=>{
    const team=teams.find(item=>item.id===button.dataset.archive); if(!team)return;
    const hasResults=results.some(result=>result.teamId===team.id);
    if(!confirm(hasResults?"This team has submitted results. Archive it and preserve its history?":"Archive this team?"))return;
    try {
      await saveTeam({...team,active:false,archivedAt:new Date().toISOString()});
      toast("Team archived");
    } catch (error) {
      toast(error.code === "permission-denied"
        ? "No permission to archive this team. Sign in with the authorized scorer account."
        : "Could not archive team. Please try again.");
    }
  }));
  document.querySelectorAll("[data-delete-team]").forEach(button=>button.addEventListener("click",async()=>{
    const team=teams.find(item=>item.id===button.dataset.deleteTeam); if(!team)return;
    if(!confirm(`Delete "${team.name}" and all saved scores for this team? This cannot be undone.`))return;
    try {
      await deleteTeam(team.id);
      if(selectedTeam?.id===team.id){
        selectedTeam=null;selectedRound=null;sheetApi=null;currentTotal=0;
        $("scoreSheetPanel").classList.add("hidden");
        document.querySelectorAll(".round-options button").forEach(item=>item.classList.remove("selected"));
        renderTeamPicker();
      }
      toast("Team and its scores deleted");
    } catch (error) {
      toast(error.code === "permission-denied"
        ? "No permission to delete this team."
        : "Could not delete team and scores. Please try again.");
    }
  }));
}

document.querySelectorAll(".category-options button").forEach(button=>button.addEventListener("click",()=>{
  document.querySelectorAll(".category-options button").forEach(item=>item.classList.remove("selected"));button.classList.add("selected");
  selectedCategory=button.dataset.category;selectedTeam=null;selectedRound=null;
  $("scoreSheetPanel").classList.add("hidden");
  document.querySelectorAll(".round-options button").forEach(item=>item.classList.remove("selected"));
  renderTeamPicker();
}));
$("scoreTeamSearch").addEventListener("input",renderTeamPicker);
function renderTeamPicker(){
  if(!selectedCategory){$("scoreTeamList").innerHTML="<p>Select a category first.</p>";return;}
  const search=$("scoreTeamSearch").value.trim().toLowerCase();
  const list=teams.filter(team=>team.category===selectedCategory&&team.active!==false&&(team.name||"").toLowerCase().includes(search));
  $("scoreTeamList").innerHTML=list.length?list.map(team=>`<button type="button" data-score-team="${team.id}" class="${selectedTeam?.id===team.id?"selected":""}">${escapeHtml(team.name)}</button>`).join(""):'<p>No teams registered. <button type="button" id="goTeam">Add a team</button></p>';
  document.querySelectorAll("[data-score-team]").forEach(button=>button.addEventListener("click",()=>{
    selectedTeam=teams.find(team=>team.id===button.dataset.scoreTeam);selectedRound=null;
    document.querySelectorAll("[data-score-team]").forEach(item=>item.classList.remove("selected"));button.classList.add("selected");
    document.querySelectorAll(".round-options button").forEach(item=>item.classList.remove("selected"));
    $("scoreSheetPanel").classList.add("hidden");
  }));
  $("goTeam")?.addEventListener("click",()=>document.querySelector('[data-view="teams"]').click());
}
document.querySelectorAll(".round-options button").forEach(button=>button.addEventListener("click",()=>{
  if(!selectedCategory||!selectedTeam)return toast("Select a category and team first.");
  selectedRound=Number(button.dataset.round);
  document.querySelectorAll(".round-options button").forEach(item=>item.classList.remove("selected"));button.classList.add("selected");
  $("scoreCategory").textContent=categoryLabel(selectedCategory);$("scoreTeam").textContent=selectedTeam.name;$("scoreRound").textContent=`Round ${selectedRound}`;
  $("scoreSheetPanel").classList.remove("hidden");
  resetRunTimeInput();
  $("scoreSheetTitle").textContent=`${CATEGORIES[selectedCategory].label} Score Sheet`;
  sheetApi=createScoreSheet(
    selectedCategory,
    $("scoreSheet"),
    total=>{$("liveTotal").textContent=total;currentTotal=total;},
    maximum=>{$("scoreMaximum").textContent=`Maximum: ${maximum}`;}
  );
  // Existing result is shown only at submission for explicit replacement confirmation.
}));

$("scoreSheet").addEventListener("submit",async event=>{
  event.preventDefault();
  if(!selectedCategory||!selectedTeam||!selectedRound)return toast("Complete the scoring workflow first.");
  const actualTimeMilliseconds=parseRunTime($("runTimeInput").value);
  if(actualTimeMilliseconds===null)return toast("Enter the run time as MM:SS:MM.");
  const existing=results.find(result=>result.teamId===selectedTeam.id&&Number(result.roundNumber)==selectedRound);
  if(existing&&!confirm(`Round ${selectedRound} already has ${existing.totalScore} points. Replace the existing result?`))return;
  const result={
    id:existing?.id||crypto.randomUUID(),teamId:selectedTeam.id,teamName:selectedTeam.name,category:selectedCategory,
    roundNumber:selectedRound,actualTimeTaken:actualTimeMilliseconds/1000,actualTimeMilliseconds,
    taskBreakdown:sheetApi.getBreakdown(),totalScore:currentTotal,submissionTimestamp:new Date().toISOString()
  };
  try {
    await saveResult(result);
  } catch (error) {
    toast(error.code === "permission-denied"
      ? "No permission to submit this score. Sign in with the authorized scorer account."
      : "Could not submit score. Please try again.");
    return;
  }
  toast("Score submitted successfully");
  $("scoreSheetPanel").classList.add("hidden");
  selectedRound=null;document.querySelectorAll(".round-options button").forEach(item=>item.classList.remove("selected"));
  refreshHistory();
});

function refreshHistory(){
  const category=$("historyCategory").value;const search=$("historySearch").value.trim().toLowerCase();
  const list=[...results].filter(result=>(!category||result.category===category)&&(result.teamName||"").toLowerCase().includes(search)).sort((a,b)=>new Date(b.submissionTimestamp)-new Date(a.submissionTimestamp));
  $("historyList").innerHTML=list.length?list.map(result=>`<div class="history-row"><strong>${escapeHtml(result.teamName)}</strong><span>${escapeHtml(categoryLabel(result.category))}</span><span>Round ${result.roundNumber}</span><strong>${result.totalScore} pts</strong><span>${formatResultTime(result)} · ${new Date(result.submissionTimestamp).toLocaleString()}</span><span class="history-actions"><button class="small-button danger" type="button" data-clear-score="${result.id}" aria-label="Clear score">Clear score</button></span></div>`).join(""):'<div class="muted" style="padding:24px">No submissions</div>';
  document.querySelectorAll("[data-clear-score]").forEach(button=>button.addEventListener("click",()=>{
    const result=results.find(item=>item.id===button.dataset.clearScore); if(!result)return;
    pendingClearScore=result;
    $("clearScorePrompt").textContent=`Clear ${result.teamName} — Round ${result.roundNumber} only, or all saved scores for this team?`;
    $("clearScoreDialog").showModal();
  }));
}
$("historyCategory").addEventListener("change",refreshHistory);$("historySearch").addEventListener("input",refreshHistory);
$("exportScores").addEventListener("click",downloadScoresWorkbook);
$("cancelClearScore").addEventListener("click",()=>$("clearScoreDialog").close());
function downloadScoresWorkbook(){
  if(!isAuthorizedScorer(auth?.currentUser)){
    toast(`Sign in with verified ${allowedScorerEmail} to export scores.`);
    return;
  }
  try{
    const workbook=createScoresWorkbook(categories,results);
    const blob=new Blob([workbook],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a");
    link.href=url;
    link.download=`iro-2026-scores-${new Date().toISOString().slice(0,10)}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast("Excel workbook downloaded");
  }catch(error){
    console.error("Could not create the Excel workbook.",error);
    toast("Could not create the Excel workbook. Please try again.");
  }
}

$("clearScoreDialog").addEventListener("close",()=>{pendingClearScore=null;});
$("clearThisRound").addEventListener("click",()=>clearPendingScore(false));
$("clearBothRounds").addEventListener("click",()=>clearPendingScore(true));

async function clearPendingScore(clearBothRounds){
  if(!pendingClearScore)return;
  const target=pendingClearScore;
  try {
    const cleared=await clearTeamScores(target.teamId,clearBothRounds?null:Number(target.roundNumber));
    $("clearScoreDialog").close();
    toast(cleared?`${cleared} score${cleared===1?"":"s"} cleared`:"No matching scores found.");
  } catch (error) {
    toast(error.code === "permission-denied"
      ? "No permission to clear scores."
      : "Could not clear scores. Please try again.");
  }
}

$("authDialog").addEventListener("close",()=>{});
$("authButton").addEventListener("click",async()=>{
  if(auth&&auth.currentUser){await signOut(auth);return;}
  if(!auth){toast("Scoring is temporarily unavailable. Contact an organizer.");return;}
  $("authError").textContent="";
  $("authDialog").showModal();
});
$("authCancel").addEventListener("click",()=>$("authDialog").close());
$("googleSignIn").addEventListener("click",async()=>{
  try{
    const provider=new GoogleAuthProvider();
    provider.setCustomParameters({prompt:"select_account"});
    const credential=await signInWithPopup(auth,provider);
    if(!isAuthorizedScorer(credential.user)){
      $("authError").textContent=`No entry. Only verified ${allowedScorerEmail} is allowed.`;
      return;
    }
    $("authDialog").close();
  }catch(error){
    if(error.code==="auth/popup-blocked"){
      try{
        await signInWithRedirect(auth,provider);
        return;
      }catch(redirectError){
        $("authError").textContent=authErrorMessage(redirectError);
        return;
      }
    }
    $("authError").textContent=authErrorMessage(error);
  }
});

function authErrorMessage(error){
  if(error.code==="auth/unauthorized-domain"){
    return `Add ${window.location.hostname} to Firebase Authentication's Authorized domains, then try again.`;
  }
  if(error.code==="auth/operation-not-allowed"){
    return "Google sign-in is disabled. Enable Google under Firebase Authentication sign-in providers.";
  }
  if(error.code==="auth/popup-closed-by-user"){
    return "The Google sign-in window was closed before sign-in finished.";
  }
  if(error.code==="auth/popup-blocked"){
    return "Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.";
  }
  return `Google sign-in failed${error.code ? ` (${error.code})` : ""}. Check your connection or contact an organizer.`;
}

function refreshAll(){renderTeams();refreshHistory();renderDashboard();}
function refreshDeclarationStatus(){
  const timestamps = Object.values(categoryDeclarations)
    .map(declaration => Date.parse(declaration.declaredAt))
    .filter(timestamp => Number.isFinite(timestamp));
  $("declarationStatus").textContent = timestamps.length
    ? `Top three last declared ${new Date(Math.max(...timestamps)).toLocaleString()}.`
    : "No top three declared yet.";
  updateDeclarationControls();
}
function updateDeclarationControls(){
  const canManage = localMode || (firestoreReady && isAuthorizedScorer(auth?.currentUser));
  const hasDeclaredTeams = categories.some(category =>
    Array.isArray(categoryDeclarations[category]?.declaredTeamIds) &&
    categoryDeclarations[category].declaredTeamIds.length > 0
  );
  $("declareTopThree").disabled = !canManage;
  $("undeclareTopThree").disabled = !canManage || !hasDeclaredTeams;
}
function renderDashboard(){
  $("dashboardStats").innerHTML=categories.map(category=>{
    const teamCount=teams.filter(team=>team.category===category&&team.active!==false).length;
    const participated=new Set(results.filter(result=>result.category===category).map(result=>result.teamId)).size;
    return `<div class="stat-card"><span>${escapeHtml(categoryLabel(category))} teams</span><strong>${teamCount}</strong><small>${participated} participated</small></div>`;
  }).join("");
}
function initializeRunTimeInput(){
  $("runTimeInput").addEventListener("input",()=>{
    const input=$("runTimeInput");
    input.value=formatRunTimeInput(input.value);
  });
}
function resetRunTimeInput(){
  $("runTimeInput").value="";
}
function formatResultTime(result){
  const milliseconds=Number(result.actualTimeMilliseconds ?? Number(result.actualTimeTaken ?? result.actualTimeSeconds ?? 0)*1000);
  return formatRunTime(milliseconds);
}
function escapeHtml(value){const div=document.createElement("div");div.textContent=value||"";return div.innerHTML;}
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2600);}

initializeRunTimeInput();
initFirebase();
