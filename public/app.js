import { syncHtml, syncHtmlParts } from './dom-sync.js';
import { TextRenderCache } from './render-cache.js';
import {MediaCards} from './media-cards.js';
import {mediaKind} from './media-types.js';
import {searchSessions,sessionSearchActive,sessionFilterLabels} from './session-search.js';
import {sessionAttention,attentionLabel,TaskNotices} from './session-attention.js';
import {ProjectOrder} from './project-order.js';
import {ProjectManagement} from './project-management.js';
import {ProjectSorter} from './project-sort.js';
import {deviceName as validateComputerName} from './device-names.js';
import {pendingSessions,nextPendingSession} from './unread-navigation.js';
import {isLocalHtml,isLocalDocument,htmlPreviewUrl,htmlLinkMatches} from './html-links.js';
import { effectiveSettings, effortLabels, projectsForDevice, sessionChoices } from './composer-settings.js';
import {selectableModels,preferredModel} from './model-preferences.js';
import { runtimeNotice, composerModelLabel } from './runtime-status.js';
import { checkAccess, setupAccess, showAccessRequired } from './access.js';
import { normalizeQuestions } from './questions.js';
import { Drafts, LiveConnection, requestId } from './reliability.js';
import { sessionIndicator, codexSettingsLabel, canMarkSessionRead } from './session-status.js';
import { projectCounts, quotaWindowName,compactTokens,TokenRateTracker } from './usage.js';
import {usagePeriod,usageRangeKey} from './usage-range.js';
import { TimelineViewport } from './timeline-scroll.js';
import { approvalChoices } from './native-requests.js';
import { turnControls, turnInput } from './turn-controls.js';
import {setupServiceHealth,renderServiceHealth} from './service-health.js';
import {setupThreadOwnership} from './thread-ownership.js';
import {ImageUploads} from './uploads.js';
import {LocalImages} from './local-images.js';
import {setupConnectors} from './connectors.js';
import {deviceSession} from './device-selection.js';
import {DirectConnections,requestDevice,peerResponse} from './direct-connection.js';
import {applyHistoryUpdate} from './history-sync.js';
import {HistoryPreloader} from './history-preload.js';
import {setupComputerEntries} from './computer-entries.js';
import {ContextTools} from './context-tools.js';
import {contextFromText} from './context-state.js';
import {performanceSettings} from './performance-settings.js';
import {setupPerformanceSettings} from './performance-settings-ui.js';
import {setupMaintenance} from './maintenance.js';
import {itemTiming,commandTiming} from './command-timing.js';
import {setupChatGptMode} from './chatgpt-mode.js';
import {enhanceFileLinkHtml,fileExtPillHtml,CHEVRON_DOWN_SVG,formatWorkedDurationZh} from './t3-timeline.js';
import {updateInspectorDiffPopover,bindInspectorDiffPopover,openDiffModal,setupSelectionToolbar,createMinimapController,formatQuotedSelection} from './t3-chrome.js';
import {serializeCitationsIntoPrompt,renderCitationChipsHtml,renderSentCitationsHtml,createCitationNotePopover,createSideChatController,syncCitationHighlights} from './t3-sidechat.js';
import {projectBadgeHtml,relativeTimeZh,workingElapsedZh} from './project-badge.js';
import {buildEffortFxHtml,codexPermIconSvg} from './effort-fx.js';
import {ResumeCache,resumeSnapshot} from './resume-cache.js';
import {connectionExperience} from './connection-state.js';
import {setupMobileLayout} from './mobile-layout.js';
import {setupAppInstall} from './app-install.js';
import {setupBackgroundNotices} from './background-notices.js';
import {appIconThemes,resolveAppIcon} from './app-icon-themes.js';
import {LatestNavigation} from './latest-navigation.js';
import {createCodexThreadFind} from './codex-thread-find.js';
import {createCodexThreadMenu} from './codex-thread-menu.js';
import {createNewThreadPalette} from './codex-new-thread-palette.js';
import {createCodexT3Handoff} from './codex-t3-handoff.js';
import {resolveWorkingSince,partitionAndSortCodexFeed} from './codex-feed-sort.js';
import {createSidebarFlipAnimator,createThreadUndoManager,createActionSweepController,pickNextActiveAfterSettle} from './codex-sidebar-ux.js';
import {classifyNoticeChimeKind,createChimePlayer} from './codex-chime.js';
import {PROSE_SIZE_STEPS,CODE_SIZE_STEPS,createPromptHistory,shouldFoldLargePaste,nextPastedTextName,formatPastedTextStats,serializePastedTextsIntoPrompt,buildMarkdownFilename,triggerMarkdownDownload,createReadingPreferences} from './codex-input-reading.js';
import {formatSnoozeCountdownZh,computeSnoozeOptions} from './codex-snooze.js';
import {createRecentSearches,createQuickSwitcher} from './codex-quick-switcher.js';
import {renderT3HistoryUsageHtml,bindHistoryUsageInteractions} from './codex-usage-view.js';
import {activeSidebarDevices,resolveDeviceFilter,buildDeviceTabsHtml,formatRemoteDeviceBadgeHtml,buildDirectPeerEvent,formatSidebarStatus} from './codex-multi-device.js';
import {renderVisualizeCardHtml,mountVisualizeHost} from './codex-visualize.js';

const state = { devices: [], sessions: [], projects: [], catalogs: new Map(), catalogLoads: new Set(), attachments: [], pastedTexts: [], uploading: 0, sending: false, sessionsChoices: {}, activeSessionId: null, activeProjectId: null, draftNewThread: null, inlineRenameSessionId: null, inlineRenameValue: '', sessionListLimits: new Map(), selectedDeviceId: 'local', views: new Map(), timelineLimits: new Map(), historyLoads: new Set(), historyReloads: new Set(), openDetailKeys: new Set(), closedLiveWorkKeys: new Set(), stream: null, privacyMode: false };
const memoryStorage = new Map();
const privacyAwareStorage = {
  getItem(key) {
    if (state.privacyMode) return memoryStorage.has(key) ? memoryStorage.get(key) : null;
    try { return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : (memoryStorage.get(key) ?? null); }
    catch { return memoryStorage.get(key) ?? null; }
  },
  setItem(key, value) {
    const str = String(value);
    if (state.privacyMode) { memoryStorage.set(key, str); return; }
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, str); else memoryStorage.set(key, str); }
    catch { memoryStorage.set(key, str); }
  },
  removeItem(key) {
    memoryStorage.delete(key);
    if (state.privacyMode) return;
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(key); } catch {}
  }
};
const safeStorageGet = key => privacyAwareStorage.getItem(key);
const safeStorageSet = (key, value) => privacyAwareStorage.setItem(key, value);
const safeStorageRemove = key => privacyAwareStorage.removeItem(key);
let contextTools=null;
let codexMinimap=null;
let codexVisualizeHost=null;
let codexThreadFind=null;
let codexThreadMenu=null;
let codexNewThreadPalette=null;
let codexQuickSwitcher=null;
let codexT3Handoff=null;
const acknowledgedSnoozeWake=new Map();
const seenSnoozeWokeAt=new Map();
const CODEX_CLOCK_SVG='<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
const CODEX_STATUS_DONE_SVG='<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m8.5 12.2 2.3 2.3 4.7-5"/></svg>';
const CODEX_STATUS_APPROVAL_SVG='<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
const CODEX_STATUS_INPUT_SVG='<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.8.8c0 1.6-2.3 2-2.3 3.2"/><path d="M12 17h.01"/></svg>';
const CODEX_STATUS_FAILED_SVG='<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
let quickCreatingThread=false;
let sideChatCtrl=null;
let citationNotePopover=null;
const codexCitationsBySession=new Map();
const codexReplyBySession=new Map();
let pendingEditFromHere=null;
let editFromHereSubmitting=false;
let forkingTurnKey=null;
const questionAttachmentDrafts=new Map();
const questionStepState=new Map();
const questionCustomTextDrafts=new Map();
const sessionPermissionDirty=new Set();
const approvalFormDrafts=new Map();
let approvalOverflowOpenKey=null;
const T3_APPROVAL_ICON_SVG='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
const T3_APPROVAL_MORE_SVG='<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="19" cy="12" r="1.75"/></svg>';
const CODEX_DRAFT_PENCIL_SVG='<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const T3_QUEUE_STEER_SVG='<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 10 20 15 15 20"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/></svg>';
const T3_QUEUE_WITHDRAW_SVG='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>';
const T3_QUEUE_DELETE_SVG='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
const sessionDraftBadgeState=new Map();
const CODEX_LIST_TODO_SVG='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="6" height="6" rx="1"/><path d="m3 17 2 2 4-4"/><path d="M13 6h8M13 12h8M13 18h8"/></svg>';
const CODEX_HAMMER_SVG='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 12-8.5 8.5c-.83.83-2.17.83-3 0 0 0 0 0 0 0a2.12 2.12 0 0 1 0-3L12 9"/><path d="M17.64 15 22 10.64"/><path d="m20.91 11.7-1.25-1.25c-.6-.6-.93-1.4-.93-2.25v-.86L16.01 4.6a5.56 5.56 0 0 0-3.94-1.64H9l.92.82A6.18 6.18 0 0 1 12 8.4v1.56l2 2h2.47l2.26 1.91"/></svg>';
const CODEX_COPY_SVG='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const CODEX_DOWNLOAD_SVG='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>';
const promptHistory=createPromptHistory({storage:privacyAwareStorage});
const promptHistoryNav=promptHistory.createNavigator();
const readingPrefs=createReadingPreferences({storage:privacyAwareStorage,rootEl:typeof document!=='undefined'?document.documentElement:null,bodyEl:typeof document!=='undefined'?document.body:null});
let forceInlinePasteUntil=0;
let activePastedTextPreviewId=null;
const CODEX_FORK_SVG='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>';
const CODEX_REPLY_SVG='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>';
const CODEX_CHECK_SVG='<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const CODEX_TERMINAL_SVG='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 17 6-6-6-6"/><path d="M12 19h8"/></svg>';
const CODEX_THINKING_SVG='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
const CODEX_EDIT_SVG='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const CODEX_LINK_SVG='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
const CODEX_SQUARE_PEN_SVG='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/></svg>';
const CODEX_FOLDERS_SVG='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 17a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3.9a2 2 0 0 1-1.69-.9l-.81-1.2a2 2 0 0 0-1.67-.9H8a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2Z"/><path d="M2 8v11a2 2 0 0 0 2 2h14"/></svg>';
const CODEX_PIN_SVG='<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';
const CODEX_CHEVRON_RIGHT_SVG='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const CODEX_CHEVRON_DOWN_SVG='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
let activeDockedQuestion=null;
let promptInputFocused=false;
let autoHistoryCooldownUntil=0;
state.autoLoadImages=true;
try{
  const savedAutoImg=localStorage.getItem('codex-relay-auto-load-images');
  if(savedAutoImg==='false')state.autoLoadImages=false;
}catch{}
state.promptSuggestionsEnabled=true;
try{
  const savedPromptSug=localStorage.getItem('codex-relay-prompt-suggestions');
  if(savedPromptSug==='false')state.promptSuggestionsEnabled=false;
}catch{}
state.promptSuggestions=new Map();
state.dismissedPromptSuggestions=new Set();
let promptSuggestionTimer=null;
let promptSuggestionAbort=null;
const promptSuggestionFetchedKeys=new Set();
state.sessionQuery='';state.sessionFilter='all';state.sessionResultLimit=5;
state.codexProjectFilter='';state.codexProjectSearch='';state.codexDefaultLimit=10;state.codexFeedLimit=10;
state.codexWorkingCollapsed=false;state.codexSnoozedCollapsed=true;state.codexSnoozedLimit=20;state.codexSettledCollapsed=true;state.codexSettledLimit=30;
try{
  state.codexProjectFilter=localStorage.getItem('codex-relay-project-filter')||'';
  const savedLim=localStorage.getItem('codex-relay-sidebar-limit');
  if(savedLim==='all'){state.codexDefaultLimit='all';state.codexFeedLimit='all';}
  else if([5,10,20].includes(Number(savedLim))){state.codexDefaultLimit=Number(savedLim);state.codexFeedLimit=Number(savedLim);}
}catch{}
state.pendingMode=false;state.pendingSwitching=false;state.unreadVisit=null;
state.collapsedProjects=new Set();
try{state.collapsedProjects=new Set(JSON.parse(localStorage.getItem('codex-relay-collapsed-projects') || '[]'));state.sessionListLimits=new Map(Object.entries(JSON.parse(localStorage.getItem('codex-relay-project-limits') || '{}')));}catch{}
state.usages = new Map();
state.historicalUsages=new Map();
state.limitRecoverySettings={autoResume:false};
const tokenRates=new TokenRateTracker(),historyUsageLoads=new Set();
const HISTORY_RANGE_CACHE_KEY='codex-relay-history-usage-cache-v2';
const historicalRangeUsages=new Map(),historyRangeLoads=new Set();
try{
  const savedRanges=JSON.parse(localStorage.getItem(HISTORY_RANGE_CACHE_KEY) || '[]');
  if(Array.isArray(savedRanges)){
    for(const entry of savedRanges.slice(-12)){
      if(Array.isArray(entry) && typeof entry[0]==='string' && entry[1]?.status==='ready' && Array.isArray(entry[1]?.series?.points))historicalRangeUsages.set(entry[0],entry[1]);
    }
  }
}catch{}
function persistHistoricalRangeCache(){
  if(state.privacyMode)return;
  try{
    const readyEntries=[...historicalRangeUsages.entries()].filter(([,v])=>v?.status==='ready').slice(-12);
    safeStorageSet(HISTORY_RANGE_CACHE_KEY,JSON.stringify(readyEntries));
  }catch{}
}
const defaultUsagePeriod=usagePeriod('month');
state.historyUsageFilter={preset:'month',start:defaultUsagePeriod.fromDate,end:defaultUsagePeriod.toDate};
state.historyUsageBreakdownTab='model';
state.codexDeviceFilter='all';
try{state.codexDeviceFilter=localStorage.getItem('codex-relay-device-filter') || 'all';}catch{}
state.processLimits = new Map();
state.deviceSessions={};
try{state.deviceSessions=JSON.parse(localStorage.getItem('codex-relay-device-sessions') || '{}');}catch{}
try { state.sessionsChoices = JSON.parse(localStorage.getItem('codex-relay-send-options') || '{}'); } catch { /* first use */ }
// Fast is conversation-scoped; discard the old device-wide flag from earlier builds.
for (const key of Object.keys(state.sessionsChoices)) if (key.startsWith('device:')) delete state.sessionsChoices[key].serviceTier;
try { state.activeSessionId = localStorage.getItem('codex-relay-active-session'); state.restoreSessionId = state.activeSessionId; } catch { /* first use */ }
let renderTimer = null;
let fullRenderPending = false;
const pendingSends = new Map();
let draftStorage=privacyAwareStorage;
const drafts=new Drafts(draftStorage);
const resumeCache=new ResumeCache();let resumeSaveTimer=null,latestNavigation=null,restoredPreview=null;
let backgroundNotices=null;
function saveResumePreview(){
  if(state.accessRequired || state.restoringPreview || state.privacyMode)return;
  const positions=Object.fromEntries(timelineViewport.positions);
  if(timelineViewport.sessionId)positions[timelineViewport.sessionId]={top:$('messages')?.scrollTop || 0,inputId:timelineViewport.inputId};
  resumeCache.write(resumeSnapshot(state.sessions,state.activeSessionId,positions)).catch(()=>{});
}
function scheduleResumeSave(){if(typeof window==='undefined')return;clearTimeout(resumeSaveTimer);resumeSaveTimer=setTimeout(saveResumePreview,1200);}
function currentPerformance(deviceId=state.selectedDeviceId){return performanceSettings(device(deviceId)?.performanceSettings);}
function initialHistoryLimit(session=activeSession()){return currentPerformance(session?.deviceId).historyTurns;}
function requestedHistoryLimit(session){return state.timelineLimits.get(session?.id) || initialHistoryLimit(session);}
const historyPreloader=new HistoryPreloader({storage:draftStorage,delay:1800,yieldMs:120,
  getState:()=>({sessions:state.sessions,activeId:state.activeSessionId,deviceId:state.selectedDeviceId,
    enabled:currentPerformance().preloadEnabled,limit:currentPerformance().preloadCount,scope:currentPerformance().preloadScope,projectId:state.activeProjectId,historyTurns:currentPerformance().historyTurns,
    paused:typeof document==='undefined' || document.hidden || state.accessRequired || !device(state.selectedDeviceId)?.online
      || state.historyLoads.has(state.activeSessionId) || Boolean(activeSession()?.historyRequested && !activeSession()?.historyLoaded)}),
  isCached:session=>state.historyLoads.has(session.id) || session.historyRequested && !session.historyLoaded || session.loadedHistoryVersion!=null
    && (!session.historyVersion || session.loadedHistoryVersion===session.historyVersion)
    && (session.loadedHistoryLimit==='all' || requestedHistoryLimit(session)!=='all' && session.loadedHistoryLimit>=requestedHistoryLimit(session)),
  load:session=>ensureSessionHistory(session,{background:true})});
const projectOrder=new ProjectOrder(draftStorage);
let projectManager=null,projectManagerRequest=0,projectSorter=null,projectSaving=false,projectSettingsAvailable=false;
const taskNoticeTracker=new TaskNotices(draftStorage);
const taskNoticeItems=new Map();
let noticeSound=true,noticeSystem=false,noticeAudio=null;
try{noticeSound=localStorage.getItem('codex-relay-notice-sound')!=='false';}catch{}
const noticeChime=createChimePlayer({getAudioContext:()=>noticeAudio});
try{noticeSystem=localStorage.getItem('codex-relay-notice-system')==='true';}catch{}
const localImagesStore=new LocalImages(typeof indexedDB==='undefined' ? null : indexedDB,{isDisabled:()=>Boolean(state.privacyMode)});
const imageUploads=new ImageUploads({api:(...args)=>api(...args),drafts,files:localImagesStore,onChange:scope=>{
  state.uploading=imageUploads.busy;
  if(scope===(composerSessionId || '$new-task'))state.attachments=[...(drafts.get(scope).attachments || [])];
  if(typeof syncDraftBadgeIfChanged==='function')syncDraftBadgeIfChanged(scope);
  renderComposer();
}});
let composerSessionId=null;
const deliveryChecks=new Set();
const editSubmissions=new Set(),editChecks=new Set(),queueSubmissions=new Set(),queueChecks=new Set();
let modelManagementDeviceId=null;
const readingSessions=new Set();
const questionDrafts = new Map();
const questionSubmissions = new Set();
const $ = id => document.getElementById(id);
const paneStorageKey = 'codex-relay-pane-layout';
const paneState = (() => { try { return { sidebarWidth: 252, inspectorWidth: 286, sidebarCollapsed: false, inspectorCollapsed: false, ...JSON.parse(localStorage.getItem(paneStorageKey) || '{}') }; } catch { return { sidebarWidth:252, inspectorWidth:286, sidebarCollapsed:false, inspectorCollapsed:false }; } })();

function savePaneLayout() { try { safeStorageSet(paneStorageKey, JSON.stringify(paneState)); } catch { /* storage may be unavailable */ } }
function applyPaneLayout() {
  const app = $('app');
  app.style.setProperty('--sidebar-width', `${paneState.sidebarWidth}px`); app.style.setProperty('--inspector-width', `${paneState.inspectorWidth}px`);
  app.classList.toggle('sidebar-hidden', paneState.sidebarCollapsed); app.classList.toggle('right-hidden', paneState.inspectorCollapsed);
}
function togglePane(side, collapsed) { paneState[side === 'left' ? 'sidebarCollapsed' : 'inspectorCollapsed'] = collapsed; applyPaneLayout(); savePaneLayout(); }
function isMobileLayout() { return window.matchMedia('(max-width:650px)').matches; }
function toggleMobileNavigation(open) {
  $('app').classList.toggle('mobile-nav-open',open);
  $('mobileNavBackdrop').classList.toggle('hidden',!open);
  $('showSidebarBtn').setAttribute('aria-expanded',String(open));
  if (open) closeComposerPopovers();
  else maybeMarkSessionRead();
}
function closeMobileNavigation() { toggleMobileNavigation(false); }
const codexRelationsCache=new Map();
const codexRelationsLoads=new Set();
const codexWorkingOrder=new Map();
const optimisticSessionPatches=new Map();
let codexFlipAnimator=null;
let codexFlipFeedEl=null;
let codexSweepCtrl=null;
let codexSweepFeedEl=null;
let codexSweepPreview=null;
let codexFlatDelegatedEl=null;
let lastCodexFlatOrder=[];
let codexUndoHideTimer=null;
const UNDO_BAR_FADE_MS=180;
function setOptimisticSessionPatch(id,patch,ttlMs=3000){
  if(!id)return;
  const prev=optimisticSessionPatches.get(id);
  optimisticSessionPatches.set(id,{patch:{...(prev?.expiresAt>Date.now()?prev.patch:{}),...patch},expiresAt:Date.now()+ttlMs});
}
function clearOptimisticSessionPatch(id,keys=null){
  if(!id)return;
  if(!keys){optimisticSessionPatches.delete(id);return;}
  const entry=optimisticSessionPatches.get(id);
  if(!entry)return;
  for(const k of keys)delete entry.patch[k];
  if(!Object.keys(entry.patch).length)optimisticSessionPatches.delete(id);
}
function getActiveOptimisticPatch(id){
  const entry=optimisticSessionPatches.get(id);
  if(!entry)return null;
  if(Date.now()>entry.expiresAt){optimisticSessionPatches.delete(id);return null;}
  return entry.patch;
}
function renderCodexUndoBar(notice){
  const bar=$('codexUndoBar'),text=$('codexUndoText');
  if(!bar||!text)return;
  if(codexUndoHideTimer!==null){clearTimeout(codexUndoHideTimer);codexUndoHideTimer=null;}
  if(notice){
    text.textContent=notice.summary;
    bar.classList.remove('hidden','is-hiding');
    bar.setAttribute('aria-hidden','false');
  }else{
    if(bar.classList.contains('hidden'))return;
    bar.classList.add('is-hiding');
    bar.setAttribute('aria-hidden','true');
    codexUndoHideTimer=setTimeout(()=>{
      codexUndoHideTimer=null;
      bar.classList.add('hidden');
    },UNDO_BAR_FADE_MS);
  }
}
const codexUndoManager=createThreadUndoManager({
  timeoutMs:5000,
  onChange:renderCodexUndoBar,
  onError:err=>showComposeNotice('撤销失败：'+(err?.message||err),true)
});
let lastNonPersistentEffort='';
let codexModelSearchQuery='';
let codexFxSignature='';
let codexSlashState={open:false,items:[],activeIndex:0};
let inspectorModeRef='codex';
function isInspectorOpen(){return Boolean($('inspector')?.classList.contains('is-open'));}
function updateInspectorBadge(){}
function closeSubagentModal(){$('subagentModal')?.classList.add('hidden');}
function openSubagentModal({title='子代理详情',meta='',items=[],formatText=text=>escapeHtml(text),t3Url=null}={}){
  if($('subagentModalTitle'))$('subagentModalTitle').textContent=title;
  if($('subagentModalMeta'))$('subagentModalMeta').textContent=meta;
  const t3Btn=$('openSubagentInT3Btn');
  if(t3Btn){t3Btn.hidden=!t3Url;if(t3Url)t3Btn.href=t3Url;}
  const body=$('subagentModalBody');
  if(body){
    if(!items.length){
      syncHtml(body,'<div class="muted">暂无可展示的对话记录。</div>');
    }else{
      const html=items.map(item=>{
        if(item.type==='user_message'||item.type==='assistant_message'){
          const isUser=item.type==='user_message';
          return `<div class="subagent-msg${isUser?' user':''}"><span class="subagent-msg-role">${isUser?'指令':'子代理'}</span><div class="markdown">${formatText(item.text||'')}</div></div>`;
        }
        const label=item.title||item.command||item.fileName||item.toolName||item.type||'操作';
        const detail=item.output||item.input||item.text||'';
        return `<details class="subagent-tool"><summary>${escapeHtml(String(label))}</summary>${detail?`<pre>${escapeHtml(String(detail))}</pre>`:''}</details>`;
      }).join('');
      syncHtml(body,html);
    }
  }
  $('subagentModal')?.classList.remove('hidden');
}
function setInspectorOpen(open,{onOpen=null}={}){
  const el=$('inspector');if(!el)return;
  const next=Boolean(open);
  if(next&&typeof window!=='undefined'&&window.innerWidth<1280)sideChatCtrl?.close?.();
  el.classList.toggle('is-open',next);
  $('showInspectorBtn')?.setAttribute('aria-expanded',String(next));
  if(next)onOpen?.();
}
function setupPaneLayout() {
  applyPaneLayout();
  $('hideSidebarBtn').onclick = () => isMobileLayout() ? closeMobileNavigation() : togglePane('left', true);
  $('showSidebarBtn').onclick = () => isMobileLayout() ? toggleMobileNavigation(!$('app').classList.contains('mobile-nav-open')) : togglePane('left', false);
  $('mobileNavBackdrop').onclick=closeMobileNavigation;
  if($('hideInspectorBtn'))$('hideInspectorBtn').onclick = () => setInspectorOpen(false);
  if($('closeInspectorBtn'))$('closeInspectorBtn').onclick = () => setInspectorOpen(false);
  window.addEventListener('keydown',event=>{
    if((event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&event.key.toLowerCase()==='b'){
      event.preventDefault();
      if(isMobileLayout())toggleMobileNavigation(!$('app').classList.contains('mobile-nav-open'));
      else togglePane('left',!paneState.sidebarCollapsed);
    }
  });
  $('showInspectorBtn').onclick = () => {
    const opening=!isInspectorOpen();
    setInspectorOpen(opening,{onOpen:()=>{
      if(inspectorModeRef==='t3')t3Mode?.refreshInspector?.();
      else void loadCodexRelations(activeSession(),{force:true,includeGit:true});
    }});
  };
  $('inspectorSubagentsToggle')?.addEventListener('click',()=>{
    const btn=$('inspectorSubagentsToggle'),list=$('inspectorSubagentsList');
    if(!btn||!list)return;
    const expanded=btn.getAttribute('aria-expanded')==='true';
    btn.setAttribute('aria-expanded',String(!expanded));
    list.hidden=expanded;
  });
  $('closeSubagentModalBtn')?.addEventListener('click',closeSubagentModal);
  $('closeSubagentModalFooterBtn')?.addEventListener('click',closeSubagentModal);
  $('subagentModal')?.addEventListener('click',event=>{if(event.target===$('subagentModal'))closeSubagentModal();});
  document.addEventListener('pointerdown',event=>{
    if(!isInspectorOpen())return;
    if(event.target.closest('#inspector')||event.target.closest('#showInspectorBtn')||event.target.closest('#subagentModal'))return;
    setInspectorOpen(false);
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'){
      if(!$('subagentModal')?.classList.contains('hidden'))closeSubagentModal();
      else if(isInspectorOpen())setInspectorOpen(false);
    }
  });
  const handle = $('leftResize');
  if(handle){
    let dragging = false; let startX = 0; let startWidth = 0;
    handle.addEventListener('pointerdown', event => { if (paneState.sidebarCollapsed) return; dragging = true; startX = event.clientX; startWidth = paneState.sidebarWidth; handle.classList.add('dragging'); document.body.classList.add('is-resizing'); handle.setPointerCapture?.(event.pointerId); event.preventDefault(); });
    handle.addEventListener('pointermove', event => { if (!dragging) return; const next = startWidth + (event.clientX - startX); paneState.sidebarWidth = Math.max(190, Math.min(420, next)); applyPaneLayout(); });
    const stop = () => { if (!dragging) return; dragging = false; handle.classList.remove('dragging'); document.body.classList.remove('is-resizing'); savePaneLayout(); };
    handle.addEventListener('pointerup', stop); handle.addEventListener('pointercancel', stop); handle.addEventListener('dblclick', () => { paneState.sidebarWidth = 252; applyPaneLayout(); savePaneLayout(); });
  }
}

async function hubApi(path, options = {}) {
  const {timeoutMs=20000,deviceId,networkMessage='连接中断或响应超时，输入已保留。',...requestOptions}=options;
  const abort=new AbortController();const timer=setTimeout(()=>abort.abort(),timeoutMs);
  try {
    const response = await fetch(path, { ...requestOptions,signal:requestOptions.signal || abort.signal,headers: { 'content-type': 'application/json', ...(requestOptions.headers || {}) } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {const error=new Error(body.error || `请求失败（${response.status}）`);error.status=response.status;if(response.status===401)requirePairing();throw error;}
    return body;
  }catch(error){if(error.status)throw error;throw new Error(networkMessage);}
  finally{clearTimeout(timer);}
}

const receiptDevices=new Map();
const directConnections=new DirectConnections({signal:hubApi,onEvent:(id,type,data)=>{
  const evt=buildDirectPeerEvent(state,id,type,data);
  if(evt)applyEvent(evt);
},onChange:(id,mode)=>{
  if(mode==='relay' && !state.accessRequired)hubApi('/api/bootstrap').then(data=>{if(data.devices)applyEvent({type:'snapshot',...data});}).catch(()=>{});
  renderDevices();
}});
function restoreReceiptOwners(){for(const [scope,draft] of Object.entries(drafts.items)){
  const owner=scope==='$new-task' ? draft.pending?.body.deviceId : state.sessions.find(item=>item.id===scope)?.deviceId;
  if(owner)for(const job of [draft.pending,draft.edit?.submission,draft.queueAction])if(job?.id)receiptDevices.set(job.id,owner);
}}
async function api(path,options={}){
  const id=requestDevice(path,options,{sessions:state.sessions,selectedDeviceId:state.selectedDeviceId,receiptDevices});
  if(id){try{const body=JSON.parse(options.body || '{}');if(body.requestId)receiptDevices.set(body.requestId,id);}catch{}}
  let response;
  if(id && directConnections.ready(id))response=peerResponse(await directConnections.request(id,path,options));
  else return hubApi(path,{...options,headers:{...(options.headers || {}),...(id ? {'x-codex-device':id} : {})}});
  const body=await response.json().catch(()=>({}));if(!response.ok){const error=new Error(body.error || '执行设备请求失败');error.status=response.status;throw error;}return body;
}
let appliedComposerDockHeight=148;
let composerDockResizeObserver=null;
function syncComposerDockHeight({allowShrink=!promptInputFocused}={}){
  const dock=$('codexComposerDock');
  const messages=$('messages');
  if(!dock || !messages?.style?.setProperty)return;
  const measured=Math.ceil(dock.offsetHeight || 0);
  if(measured<=0)return;
  appliedComposerDockHeight=allowShrink?measured:Math.max(appliedComposerDockHeight,measured);
  messages.style.setProperty('--composer-dock-height',`${appliedComposerDockHeight}px`);
}
function ensureComposerDockObserver(){
  if(composerDockResizeObserver || typeof ResizeObserver==='undefined')return;
  const dock=$('codexComposerDock');
  if(!dock)return;
  composerDockResizeObserver=new ResizeObserver(()=>syncComposerDockHeight({allowShrink:!promptInputFocused}));
  composerDockResizeObserver.observe(dock);
  syncComposerDockHeight({allowShrink:true});
}
function autoResizePrompt(){
  const el=$('promptInput');
  if(!el||typeof el.scrollHeight!=='number')return;
  if(isMobileLayout()||document.documentElement?.classList?.contains('composer-expanded')){el.style.height='';syncComposerDockHeight({allowShrink:!promptInputFocused || !el.value});return;}
  const parent=el.parentElement;
  const prevMinHeight=parent?.style?.minHeight;
  const prevHeight=el.offsetHeight || 0;
  const prevScrollTop=el.scrollTop || 0;
  if(parent?.style && prevHeight>0)parent.style.minHeight=`${prevHeight}px`;
  el.style.height='0px';
  const measured=el.scrollHeight;
  if(!measured)el.style.height='auto';
  const nextH=Math.min(Math.max(el.scrollHeight,44),220);
  el.style.height=`${nextH}px`;
  if(parent?.style)parent.style.minHeight=prevMinHeight || '';
  if(typeof el.scrollTop==='number')el.scrollTop=prevScrollTop;
  syncComposerDockHeight({allowShrink:!promptInputFocused || !el.value});
}
function sessionHasUnsentDraft(sessionId){
  if(!sessionId)return false;
  if(sessionId===composerSessionId){
    const text=$('promptInput')?.value||'';
    const uploads=typeof imageUploads!=='undefined'?imageUploads.list(sessionId).length:0;
    return Boolean(text.trim()||state.attachments.length||state.pastedTexts.length||uploads);
  }
  const d=drafts.get(sessionId);
  const uploads=typeof imageUploads!=='undefined'?imageUploads.list(sessionId).length:0;
  return Boolean(d?.text?.trim()||d?.attachments?.length||d?.pastedTexts?.length||uploads);
}
function syncDraftBadgeIfChanged(sessionId){
  if(!sessionId||sessionId==='$new-task'||sessionId==='$draft-new-thread')return;
  const has=sessionHasUnsentDraft(sessionId);
  const prev=sessionDraftBadgeState.get(sessionId);
  if(prev===has)return;
  sessionDraftBadgeState.set(sessionId,has);
  if(prev!==undefined && typeof renderSessions==='function')renderSessions();
}
function discardSessionDraft(sessionId){
  if(!sessionId)return;
  const prev={...(drafts.get(sessionId)||{})};
  prev.text='';prev.attachments=[];prev.pastedTexts=[];
  drafts.set(sessionId,prev);
  if(typeof imageUploads!=='undefined'){
    for(const task of imageUploads.list(sessionId))imageUploads.remove(task.id);
  }
  if(sessionId===composerSessionId){
    if($('promptInput'))$('promptInput').value='';
    state.attachments=[];
    state.pastedTexts=[];
    promptHistoryNav.reset();
    autoResizePrompt();
    renderComposer();
  }
  sessionDraftBadgeState.set(sessionId,false);
  renderSessions();
}
function saveDraft(){if(composerSessionId){drafts.set(composerSessionId,{...drafts.get(composerSessionId),text:$('promptInput').value,attachments:[...state.attachments],pastedTexts:[...state.pastedTexts]});syncDraftBadgeIfChanged(composerSessionId);}}
function restoreDraft(id){
  if(composerSessionId===id)return;
  saveDraft();composerSessionId=id;
  const draft=drafts.get(id);$('promptInput').value=draft.text || '';state.attachments=[...(draft.attachments || [])];state.pastedTexts=[...(draft.pastedTexts || [])];
  promptHistoryNav.reset();
  autoResizePrompt();
  if(draft.pending)reconcileDelivery(id);
  if(draft.edit?.submission)reconcileEdit(id);
  if(draft.queueAction)reconcileQueueAction(id);
}
function applyEditDelivery(receipt) {
  const draft=drafts.get(receipt.sessionId),edit=draft.edit;
  if(edit?.submission?.id!==receipt.id)return;
  edit.submission.state=receipt.state;
  if(receipt.state==='accepted')delete draft.edit;
  else if(receipt.state==='failed') {edit.error=receipt.error || '编辑发送失败，内容已保留。';delete edit.submission;}
  drafts.set(receipt.sessionId,draft);scheduleRender();
}
async function reconcileEdit(id) {
  const edit=drafts.get(id).edit;if(!edit?.submission || editChecks.has(id))return;
  editChecks.add(id);
  try {const receipt=await api('/api/deliveries/'+edit.submission.id);if(receipt.found)applyEditDelivery(receipt);else {edit.submission.state='not-found';drafts.set(id,drafts.get(id));}}
  catch {/* Preserve the original edit request until its outcome is known. */}
  finally {editChecks.delete(id);scheduleRender();}
}
function beginMessageEdit(id) {
  const session=activeSession(),draft=drafts.get(session?.id);
  if(!session || draft.edit)return;
  const item=state.views.get(session.id)?.timeline.find(item=>item.type==='userMessage' && item.id===id);
  const source=session.editableMessages?.find(message=>message.id===id);
  if(!item || !source)return;
  draft.edit={messageId:id,text:item.text || '',images:item.images || [],expectedToken:source.token,expectedLastTurnId:source.lastTurnId};
  drafts.set(session.id,draft);render();
  $('messages').querySelector('[data-edit-input]')?.focus();
}
async function submitMessageEdit(id) {
  const session=state.sessions.find(session=>session.id===id),draft=drafts.get(id),edit=draft.edit;
  if(!session || !edit || editSubmissions.has(id))return;
  editSubmissions.add(id);edit.error='';
  if(!edit.submission) {
    const recovery=session.editRecovery?.messageId===edit.messageId ? session.editRecovery : null;
    edit.submission={id:requestId(),state:'unknown',body:{text:edit.text,expectedToken:edit.expectedToken,expectedLastTurnId:edit.expectedLastTurnId,...choicesFor(id),...(recovery ? {recoveryToken:recovery.token} : {})}};
  }
  const submission=edit.submission;drafts.set(id,draft);scheduleRender();
  try {const result=await api(`/api/sessions/${encodeURIComponent(id)}/messages/${encodeURIComponent(edit.messageId)}/edit`,{method:'POST',body:JSON.stringify({...submission.body,requestId:submission.id})});if(result.delivery)applyEditDelivery(result.delivery);await reconcileEdit(id);}
  catch(error) {
    edit.error=error.message;
    if(error.status && error.status<500)delete edit.submission;
    drafts.set(id,drafts.get(id));await reconcileEdit(id);
  } finally {editSubmissions.delete(id);scheduleRender();}
}
function renderMessageEditor(session,edit,key) {
  const pending=edit.submission,waiting=pending && pending.state!=='not-found';
  const enabled=session.controls?.edit && device(session.deviceId)?.online && state.connection==='connected' && !editSubmissions.has(session.id) && !waiting;
  const note=pending ? pending.state==='not-found' ? '未找到发送记录，可用原编号重新发送。' : '正在核对编辑结果，内容已保留。' : session.controls?.editNeedsRestart ? '桌面代理需加载新版编辑协议，请等任务结束后通过启动器重新打开 Codex。' : !session.controls?.edit ? '请等待当前回合结束或先中断，再发送编辑内容。' : session.editRecovery?.messageId===edit.messageId ? '对话已回到编辑位置，发送会继续生成。' : '发送后，将从这条消息重新生成；后续对话记录会被替换，已修改的文件不会自动撤销。';
  return `<div class="message you inline-edit" data-node-key="${escapeHtml(key)}"><div class="message-edit-card">${renderImages(edit.images)}<textarea data-edit-input aria-label="编辑已发送消息" rows="${Math.min(12,Math.max(3,edit.text.split('\n').length))}"${waiting ? ' disabled' : ''}>${escapeHtml(edit.text)}</textarea><p class="edit-note" role="status">${escapeHtml(edit.error || note)}</p><div class="edit-actions">${waiting ? '<button class="btn" type="button" data-check-edit>重新检查</button>' : '<button class="btn" type="button" data-cancel-edit>取消</button>'}<button class="btn edit-send" type="button" data-send-edit${enabled ? '' : ' disabled'}>发送</button></div></div></div>`;
}
function openEditFromHereModal(id) {
  const session=activeSession();
  if(!session)return;
  const item=state.views.get(session.id)?.timeline.find(entry=>entry.type==='userMessage' && entry.id===id);
  const source=session.editableMessages?.find(message=>message.id===id);
  if(!item || !source)return;
  pendingEditFromHere={
    sessionId:session.id,
    messageId:id,
    text:item.text || '',
    images:item.images || [],
    expectedToken:source.token,
    expectedLastTurnId:source.lastTurnId
  };
  const modal=$('editFromHereModal'),err=$('editFromHereError'),keepBtn=$('editFromHereKeepFilesBtn');
  if(err)err.textContent='';
  if(keepBtn){keepBtn.disabled=false;keepBtn.textContent='回退并保留更改';}
  modal?.classList?.remove?.('hidden');
  keepBtn?.focus?.();
}
function closeEditFromHereModal() {
  if(editFromHereSubmitting)return;
  pendingEditFromHere=null;
  $('editFromHereModal')?.classList?.add?.('hidden');
}
async function confirmEditFromHere() {
  const req=pendingEditFromHere;
  if(!req || editFromHereSubmitting)return;
  editFromHereSubmitting=true;
  const err=$('editFromHereError'),keepBtn=$('editFromHereKeepFilesBtn');
  if(err)err.textContent='';
  if(keepBtn){keepBtn.disabled=true;keepBtn.textContent='正在回退…';}
  const restoredFiles=[];
  if(Array.isArray(req.images) && req.images.length && state.activeSessionId===req.sessionId) {
    for(let i=0;i<req.images.length;i++) {
      const img=req.images[i];
      const url=img?.url || (img?.ref ? mediaUrl(img.ref) : null);
      if(!url)continue;
      try {
        const res=await fetch(url);
        if(!res.ok)continue;
        const blob=await res.blob();
        const ext=(blob.type || 'image/png').split('/')[1] || 'png';
        restoredFiles.push(new File([blob],`restored-${i+1}.${ext.replace(/[^a-z0-9]/gi,'') || 'png'}`,{type:blob.type || 'image/png'}));
      } catch {/* text restoration still succeeds */}
    }
  }
  try {
    const result=await api(`/api/sessions/${encodeURIComponent(req.sessionId)}/messages/${encodeURIComponent(req.messageId)}/rewind`,{
      method:'POST',
      body:JSON.stringify({expectedToken:req.expectedToken,expectedLastTurnId:req.expectedLastTurnId})
    });
    if(result?.session) {
      const idx=state.sessions.findIndex(s=>s.id===result.session.id);
      if(idx>=0)state.sessions[idx]={...state.sessions[idx],...result.session};
    }
    const restored=typeof result?.prompt==='string' ? result.prompt : req.text;
    const savedDraft={...drafts.get(req.sessionId),text:restored};
    drafts.set(req.sessionId,savedDraft);
    const input=$('promptInput');
    if(input && activeSession()?.id===req.sessionId){input.value=restored;if(typeof autoResizePrompt==='function')autoResizePrompt();}
    editFromHereSubmitting=false;
    closeEditFromHereModal();
    if(restoredFiles.length && typeof addImages==='function' && activeSession()?.id===req.sessionId) {
      try { await addImages(restoredFiles); } catch {}
    }
    renderComposer();
    render();
    requestAnimationFrame(()=>{
      const el=$('promptInput');
      if(el && activeSession()?.id===req.sessionId){el.focus();el.setSelectionRange?.(el.value.length,el.value.length);}
    });
  } catch(error) {
    editFromHereSubmitting=false;
    if(keepBtn){keepBtn.disabled=false;keepBtn.textContent='回退并保留更改';}
    if(err)err.textContent=error.message || '回退聊天失败。';
  }
}
async function forkFromResponse(session, turnId, messageId) {
  if(!session || !turnId || forkingTurnKey)return;
  const turnIndex=(session.turns || []).findIndex(t=>t.id===turnId);
  forkingTurnKey=`${session.id}:${turnId}`;
  render();
  try {
    const result=await api(`/api/sessions/${encodeURIComponent(session.id)}/fork`,{
      method:'POST',
      body:JSON.stringify({turnId,turnIndex:turnIndex>=0?turnIndex:null,messageId:messageId || null})
    });
    if(result?.session) {
      const idx=state.sessions.findIndex(s=>s.id===result.session.id);
      if(idx>=0)state.sessions[idx]={...state.sessions[idx],...result.session};
      else state.sessions.unshift(result.session);
      if(typeof openSession==='function')await openSession(result.session.id);
      else {state.activeSessionId=result.session.id;render();}
    }
  } catch(error) {
    const composeErr=$('composeError');
    if(composeErr)composeErr.textContent=error.message || '从该回复分叉失败。';
  } finally {
    forkingTurnKey=null;
    render();
  }
}
function replyToAssistantResponse(session, messageId, domId) {
  if(!session || !messageId)return;
  const item=state.views.get(session.id)?.timeline.find(entry=>entry.type==='agentMessage' && entry.id===messageId);
  const text=String(item?.text || '').trim();
  if(!text)return;
  const preview=text.replace(/\*\*|__|`/g,'').replace(/\s+/g,' ').trim().slice(0,120);
  codexReplyBySession.set(session.id,{messageId,domId:domId || String(messageId),text,preview});
  renderComposer();
  $('promptInput')?.focus?.();
}
function bindMessageEditors(messages,session) {
  for(const button of messages.querySelectorAll('[data-edit-message]'))button.onclick=()=>openEditFromHereModal(button.dataset.editMessage);
  for(const button of messages.querySelectorAll('[data-copy-message]'))button.onclick=()=>copyMessageText(session,button.dataset.copyMessage,button);
  for(const button of messages.querySelectorAll('[data-copy-prompt-link]'))button.onclick=()=>copyPromptLink(session,button.dataset.copyPromptLink,button);
  for(const button of messages.querySelectorAll('[data-fork-turn]'))button.onclick=()=>forkFromResponse(session,button.dataset.forkTurn,button.dataset.forkMessage);
  for(const button of messages.querySelectorAll('[data-reply-message]'))button.onclick=()=>replyToAssistantResponse(session,button.dataset.replyMessage,button.dataset.replyDomId);
  for(const button of messages.querySelectorAll('[data-export-markdown]'))button.onclick=()=>exportMessageMarkdown(session,button.dataset.exportMarkdown,button);
  const textarea=messages.querySelector('[data-edit-input]');
  if(textarea){
    textarea.oninput=()=>{const draft=drafts.get(session.id);if(draft.edit){draft.edit.text=textarea.value;drafts.set(session.id,draft);}};
    textarea.onkeydown=event=>{
      if(event.isComposing)return;
      if(event.key==='Escape'){event.preventDefault();const draft=drafts.get(session.id);delete draft.edit;drafts.set(session.id,draft);render();}
      else if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();submitMessageEdit(session.id);}
    };
  }
  for(const button of messages.querySelectorAll('[data-cancel-edit]'))button.onclick=()=>{const draft=drafts.get(session.id);delete draft.edit;drafts.set(session.id,draft);render();};
  for(const button of messages.querySelectorAll('[data-send-edit]'))button.onclick=()=>submitMessageEdit(session.id);
  for(const button of messages.querySelectorAll('[data-check-edit]'))button.onclick=()=>reconcileEdit(session.id);
}
function formatMessageTime(ts) {
  const value=Number(ts);
  if(!Number.isFinite(value)||value<=0)return '';
  const date=new Date(value);
  const now=new Date();
  const hh=String(date.getHours()).padStart(2,'0');
  const mm=String(date.getMinutes()).padStart(2,'0');
  if(date.toDateString()===now.toDateString())return `${hh}:${mm}`;
  return `${date.getMonth()+1}/${date.getDate()} ${hh}:${mm}`;
}
async function writeClipboardText(text) {
  if(navigator.clipboard?.writeText){
    try{await navigator.clipboard.writeText(text);return;}catch{/* fallback below */}
  }
  const input=document.createElement('textarea');input.value=text;input.style.position='fixed';input.style.opacity='0';document.body.appendChild(input);input.select();
  const ok=document.execCommand?.('copy');input.remove();
  if(!ok)throw new Error('copy failed');
}
function flashButtonCopied(button,label='已复制') {
  const originalHtml=button.innerHTML;
  const originalTitle=button.title;
  button.innerHTML=CODEX_CHECK_SVG;
  button.classList.add('copied');
  button.title=label;
  setTimeout(()=>{if(button.isConnected){button.innerHTML=originalHtml;button.classList.remove('copied');button.title=originalTitle||button.getAttribute('aria-label')||'复制';}},1200);
}
async function copyPromptLink(session,messageId,button) {
  if(!session?.id||!messageId)return;
  const url=`${location.origin}${location.pathname}?session=${encodeURIComponent(session.id)}&message=${encodeURIComponent(messageId)}`;
  try{
    await writeClipboardText(url);
    flashButtonCopied(button,'已复制提示词链接');
  }catch{button.title='复制链接失败，请重试';}
}
async function copyMessageText(session,itemId,button){
  const item=state.views.get(session?.id)?.timeline.find(entry=>entry.id===itemId)
    || (session?.events || []).find(event=>event.id===itemId)?.message?.params?.item;
  if(!item)return;
  const context=(item.context || []).map(ref=>`${ref.kind==='skill' ? '$' : '@'}${ref.name || ref.id || ''}`).filter(Boolean);
  const text=[...context,item.text || (item.images?.length || item.attachments?.length ? '图片或附件消息' : '')].filter(Boolean).join(context.length && item.text ? '\n\n' : '');
  if(!text)return;
  try{
    await writeClipboardText(text);
    flashButtonCopied(button,'已复制');
  }catch{button.title='复制失败，请重试';}
}
function exportMessageMarkdown(session,itemId,button){
  const item=state.views.get(session?.id)?.timeline.find(entry=>entry.id===itemId)
    || (session?.events || []).find(event=>event.id===itemId)?.message?.params?.item;
  const content=String(item?.text||'');
  if(!content.trim())return;
  const filename=buildMarkdownFilename(session?.title||session?.name||'codex-reply',item.completedAt||item.at||Date.now());
  if(triggerMarkdownDownload(filename,content)){
    flashButtonCopied(button,'已导出 Markdown');
  }else if(button){
    button.title='导出失败，请重试';
  }
}
function applyQueueDelivery(receipt) {
  const draft=drafts.get(receipt.sessionId),job=draft.queueAction;
  if(job?.id!==receipt.id)return;
  job.state=receipt.state;
  if(receipt.state==='accepted') {
    if(job.action==='withdraw') {
      const item=receipt.response?.item || job.item;
      draft.text=[draft.text,item.text].filter(Boolean).join('\n\n');
      draft.attachments=[...new Map([...(draft.attachments || []),...(item.attachments || [])].map(image=>[image.id,image])).values()];
      draft.context=[...new Map([...(draft.context || []),...(item.context || [])].map(ref=>[ref.kind+':'+(ref.id || ref.path),ref])).values()];
      if(composerSessionId===receipt.sessionId){$('promptInput').value=draft.text;state.attachments=[...draft.attachments];}
    }
    delete draft.queueAction;
  } else if(receipt.state==='failed') {delete draft.queueAction;draft.queueError=receipt.error;}
  drafts.set(receipt.sessionId,draft);scheduleRender();
}
async function reconcileQueueAction(id) {
  const draft=drafts.get(id),job=draft.queueAction;if(!job || queueChecks.has(id))return;
  queueChecks.add(id);
  try {const receipt=await api('/api/deliveries/'+job.id);if(receipt.found)applyQueueDelivery(receipt);else {job.state='not-found';drafts.set(id,drafts.get(id));}}
  catch {/* Keep the withdrawal or steer identifier after a lost response. */}
  finally {queueChecks.delete(id);scheduleRender();}
}
async function queuedInputAction(sessionId,itemId,action) {
  const session=state.sessions.find(session=>session.id===sessionId),draft=drafts.get(sessionId);
  if(!session || queueSubmissions.has(sessionId))return;
  const item=session.queuedInputs?.find(item=>item.id===itemId);
  if(!item)return;
  if(draft.queueAction && (draft.queueAction.item.id!==itemId || draft.queueAction.action!==action)){await reconcileQueueAction(sessionId);return;}
  if(!draft.queueAction)draft.queueAction={id:requestId(),item:{...item},action,body:{revision:item.revision,expectedTurnId:session.activeTurnId},state:'unknown'};
  const job=draft.queueAction;draft.queueError='';drafts.set(sessionId,draft);queueSubmissions.add(sessionId);scheduleRender();
  try {const result=await api(`/api/sessions/${encodeURIComponent(sessionId)}/queued/${encodeURIComponent(itemId)}/${action}`,{method:'POST',body:JSON.stringify({...job.body,requestId:job.id})});if(result.delivery)applyQueueDelivery(result.delivery);await reconcileQueueAction(sessionId);}
  catch(error) {const current=drafts.get(sessionId);current.queueError=error.message;if(error.status && error.status<500)delete current.queueAction;drafts.set(sessionId,current);await reconcileQueueAction(sessionId);}
  finally {queueSubmissions.delete(sessionId);scheduleRender();}
}
function renderQueuedInputs(session) {
  const host = $('queuedInputs');
  if (!host) return;
  if (state.restoringPreview || session?.cachedPreview) { syncHtml(host, ''); host.classList.add('hidden'); return; }
  const items = session?.queuedInputs || [], draft = drafts.get(session?.id), job = draft.queueAction;
  const connected = state.connection === 'connected', busy = queueSubmissions.has(session?.id) || job && job.state !== 'not-found';
  const busyRun = ['running', 'starting', 'waiting_input', 'waiting_approval', 'interrupting'].includes(session?.status);
  const headHtml = items.length
    ? `<div class="t3-queue-head"><span class="t3-queue-title">待发送队列 · ${items.length}</span><span class="t3-queue-hint">${busyRun ? '本回合结束后自动发送，或点击引导切入' : '可立即发送或撤回编辑'}</span></div>`
    : '';
  const listHtml = items.map(item => {
    const locked = item.state !== 'waiting' || busy || !connected;
    const steer = Boolean(session.controls?.steer && device(session.deviceId)?.online);
    const idle = !busyRun;
    const badgeCls = item.state === 'uncertain' ? 'is-uncertain' : item.state !== 'waiting' ? 'is-sending' : 'is-waiting';
    const badgeLabel = item.state === 'uncertain' ? '待确认' : item.state !== 'waiting' ? '发送中…' : '排队中';
    const attachChip = item.attachments?.length ? `<span class="t3-queued-attach-chip">${item.attachments.length} 张图片</span>` : '';
    const steerSvg = typeof T3_QUEUE_STEER_SVG === 'string' ? T3_QUEUE_STEER_SVG : '↪';
    const withdrawSvg = typeof T3_QUEUE_WITHDRAW_SVG === 'string' ? T3_QUEUE_WITHDRAW_SVG : '↶';
    const deleteSvg = typeof T3_QUEUE_DELETE_SVG === 'string' ? T3_QUEUE_DELETE_SVG : '×';
    return `<div class="t3-queued-item" data-node-key="queued-${escapeHtml(item.id)}"><div class="t3-queued-main"><div class="t3-queued-body"><div class="t3-queued-meta"><span class="t3-queued-badge ${badgeCls}">${badgeLabel}</span>${attachChip}</div><div class="t3-queued-text">${escapeHtml(item.text || '图片消息')}</div></div><div class="t3-queued-actions"><button class="t3-queue-steer-btn" type="button" data-queue-id="${escapeHtml(item.id)}" data-queue-action="${steer ? 'steer' : 'send'}"${locked || !steer && (!idle || !device(session.deviceId)?.online) ? ' disabled' : ''}>${steerSvg}<span>${steer ? '引导' : '发送'}</span></button><button class="t3-queue-icon-btn" type="button" data-queue-id="${escapeHtml(item.id)}" data-queue-action="withdraw" aria-label="撤回编辑待发送消息" title="撤回至输入框编辑"${locked ? ' disabled' : ''}>${withdrawSvg}</button><button class="t3-queue-icon-btn is-danger" type="button" data-queue-id="${escapeHtml(item.id)}" data-queue-action="delete" aria-label="删除待发送消息" title="删除这条待发送消息"${locked ? ' disabled' : ''}>${deleteSvg}</button></div></div>${item.state !== 'waiting' || item.error ? `<small class="t3-queued-status${item.error ? ' is-error' : ''}" role="status">${escapeHtml(item.error || (item.state === 'uncertain' ? '发送结果待确认，暂不能撤回。' : '正在发送…'))}</small>` : ''}</div>`;
  }).join('');
  const jobHtml = job ? `<p class="t3-queue-note" role="status">正在确认待发送消息的操作… <button class="link-btn" type="button" id="checkQueueActionBtn">重新检查</button>${job.state === 'not-found' ? ' <button class="link-btn" type="button" id="repeatQueueActionBtn">重试原操作</button>' : ''}</p>` : '';
  const errHtml = draft.queueError ? `<p class="t3-queue-error" role="status">${escapeHtml(draft.queueError)}</p>` : '';
  const html = headHtml + (listHtml ? `<div class="t3-queue-list">${listHtml}</div>` : '') + jobHtml + errHtml;
  syncHtml(host, html);
  host.classList.toggle('hidden', !html);
  for (const button of host.querySelectorAll('[data-queue-action]')) button.onclick = () => queuedInputAction(session.id, button.dataset.queueId, button.dataset.queueAction);
  if ($('checkQueueActionBtn')) $('checkQueueActionBtn').onclick = () => reconcileQueueAction(session.id);
  if ($('repeatQueueActionBtn')) $('repeatQueueActionBtn').onclick = () => queuedInputAction(session.id, job.item.id, job.action);
}
async function openModelManagement() {
  modelManagementDeviceId=activeSession()?.deviceId || state.selectedDeviceId;
  closeComposerPopovers();$('modelManagementModal').classList.remove('hidden');$('modelManagementError').textContent='';
  try {
    const catalog=await api(`/api/devices/${encodeURIComponent(modelManagementDeviceId)}/catalog`);
    state.catalogs.set(modelManagementDeviceId,catalog);
    const hidden=new Set(catalog.hiddenModels || []);
    syncHtml($('modelChoices'),(catalog.models || []).map(model=>`<label class="project-choice"><input type="checkbox" value="${escapeHtml(model.model)}"${hidden.has(model.model) ? '' : ' checked'}><span><strong>${escapeHtml(model.displayName || model.model)}</strong><small>${escapeHtml(model.model)}</small></span></label>`).join(''));
  } catch(error) {$('modelManagementError').textContent=error.message;}
}
async function saveModelManagement() {
  $('saveModelsBtn').disabled=true;
  try {
    const hiddenModels=[...$('modelChoices').querySelectorAll('input')].filter(input=>!input.checked).map(input=>input.value);
    const catalog=await api(`/api/devices/${encodeURIComponent(modelManagementDeviceId)}/catalog`,{method:'PATCH',body:JSON.stringify({hiddenModels})});
    state.catalogs.set(modelManagementDeviceId,catalog);$('modelManagementModal').classList.add('hidden');render();
  } catch(error) {$('modelManagementError').textContent=error.message;}
  finally {$('saveModelsBtn').disabled=false;}
}
async function refreshCatalog(deviceId) {
  await api(`/api/devices/${encodeURIComponent(deviceId)}/catalog/refresh`,{method:'POST'});
  let catalog;
  for(let attempt=0;attempt<16;attempt++){
    await new Promise(resolve=>setTimeout(resolve,500));
    catalog=await api(`/api/devices/${encodeURIComponent(deviceId)}/catalog`);
    if(!catalog.pending)break;
  }
  return catalog;
}
async function refreshModelManagement() {
  const button=$('refreshModelsBtn');button.disabled=true;$('modelManagementError').textContent='正在向桌面读取模型列表…';
  try {
    const catalog=await refreshCatalog(modelManagementDeviceId);
    state.catalogs.set(modelManagementDeviceId,catalog);
    const hidden=new Set(catalog.hiddenModels || []);
    syncHtml($('modelChoices'),(catalog.models || []).map(model=>`<label class="project-choice"><input type="checkbox" value="${escapeHtml(model.model)}"${hidden.has(model.model) ? '' : ' checked'}><span><strong>${escapeHtml(model.displayName || model.model)}</strong><small>${escapeHtml(model.model)}</small></span></label>`).join(''));
    $('modelManagementError').textContent=catalog.pending?'桌面尚未返回模型列表，请稍后再刷新。':'模型列表已刷新。';
  } catch(error) {$('modelManagementError').textContent=error.message;}
  finally {button.disabled=false;}
}
function applyDelivery(receipt){
  applyEditDelivery(receipt);applyQueueDelivery(receipt);
  const draft=drafts.get(receipt.sessionId);const pending=draft.pending;
  if(!pending || pending.id!==receipt.id)return;
  pending.state=receipt.state;pending.error=receipt.error;
  if(['accepted','waiting','consumed'].includes(receipt.state)){
    const sending=pendingSends.get(receipt.sessionId);if(sending)sending.confirmed=true;
    if(draft.text.trim()===pending.body.text && JSON.stringify(draft.attachments.map(image=>image.id))===JSON.stringify(pending.body.attachments) && JSON.stringify(draft.context || [])===JSON.stringify(pending.body.context || [])){
      draft.text='';draft.attachments=[];draft.context=[];
      if(composerSessionId===receipt.sessionId){$('promptInput').value='';state.attachments=[];}
    }
    delete draft.pending;pendingSends.delete(receipt.sessionId);if(composerSessionId===receipt.sessionId)$('composeError').textContent='';
  }else if(receipt.state==='failed'){delete draft.pending;pendingSends.delete(receipt.sessionId);if(composerSessionId===receipt.sessionId)$('composeError').textContent=receipt.error || '发送失败，输入已保留。';}
  drafts.set(receipt.sessionId,draft);if(composerSessionId===receipt.sessionId)renderComposer();
}
async function reconcileDelivery(id){
  const pending=drafts.get(id).pending;if(!pending || deliveryChecks.has(id))return;
  deliveryChecks.add(id);
  try{const receipt=await api('/api/deliveries/'+pending.id);if(receipt.found)applyDelivery(receipt);else{pending.state='not-found';drafts.set(id,drafts.get(id));}}
  catch{/* retain both the draft and the original request ID */}
  finally{deliveryChecks.delete(id);if(composerSessionId===id)renderComposer();}
}
function connectionStatus(){
  const selected=device(activeSession()?.deviceId || state.selectedDeviceId);
  const session=activeSession(),needsDesktop=session?.executionOwner==='desktop'||session?.source==='imported'&&session.executionOwner!=='runner';
  const result=connectionExperience({connection:state.connection,device:selected,cached:state.restoringPreview || session?.cachedPreview,accessRequired:state.accessRequired,needsDesktop});
  $('connectionBanner').textContent=result.text;$('connectionBanner').classList.toggle('hidden',!result.show);
  $('connectionBanner').dataset.kind=result.kind;
}

function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#039;' }[c])); }
const mediaCards=new MediaCards({sessionId:()=>state.activeSessionId,path:ref=>mediaUrl(ref),request:(...args)=>api(...args),onChange:()=>render()});
function inlineMarkdown(value) {
  const images = [];
  value=String(value);
  // Parse native visualization markers and balanced Windows path parentheses before Markdown.
  for(const link of htmlLinkMatches(value).reverse()){
    const url=htmlPreviewUrl(state.activeSessionId,link.ref,{interactive:link.interactive}) || '#';
    const document=isLocalDocument(link.ref);
    const alternate=link.interactive || document ? '' : ` <a class="html-preview-link" href="${escapeHtml(htmlPreviewUrl(state.activeSessionId,link.ref,{interactive:true}) || '#')}" target="_blank" rel="noopener noreferrer"><small>交互预览 ↗</small></a>`;
    images.push(`<a class="html-preview-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)} <small>${document ? '阅读文档' : link.interactive ? '播放／切换效果' : '打开 HTML 预览'} ↗</small></a>${alternate}`);
    value=value.slice(0,link.start)+`\u0000IMG${images.length-1}\u0000`+value.slice(link.end);
  }
  value = value.replace(/!\[([^\]]*)\]\((?:<([^>]+)>|([^\n)]+))\)/g, (_, alt, angle, plain) => {
    const ref = angle || plain;
    const kind=mediaKind(ref) || 'image';
    images.push(kind==='image' ? renderImages([{ref,name:alt}]) : mediaCards.render(ref,alt,kind));
    return `\u0000IMG${images.length - 1}\u0000`;
  });
  value = value.replace(/\[([^\]]+)\]\((?:<([^>]+)>|([^\n)]+))\)/g, (original,label,angle,plain)=>{
    const ref=angle || plain;
    if(isLocalHtml(ref)){
      images.push(`<a class="html-preview-link" href="${escapeHtml(htmlPreviewUrl(state.activeSessionId,ref) || '#')}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)} <small>打开 HTML 预览 ↗</small></a>`);
      return `\u0000IMG${images.length-1}\u0000`;
    }
    if (!mediaKind(ref)) return original;
    images.push(mediaKind(ref)==='image' ? renderImages([{ref,name:label}]) : mediaCards.render(ref,label));
    return `\u0000IMG${images.length-1}\u0000`;
  });
  // Handle local Windows / file:/// markdown links so they render as T3 cyan file chips instead of raw brackets.
  value = value.replace(/\[([^\]]+)\]\((?:<([^>]+)>|((?:file:\/\/\/|[A-Za-z]:[\\/])[^\n)]+))\)/g, (_, label, angle, plain) => {
    const ref = (angle || plain || '').trim();
    const pill = typeof fileExtPillHtml === 'function' ? (fileExtPillHtml(ref) || fileExtPillHtml(label)) : '';
    images.push(`<button type="button" class="chat-file-ref file-link-enhanced" data-copy-path="${escapeHtml(ref)}" title="点击复制路径：${escapeHtml(ref)}">${pill}${escapeHtml(label)}</button>`);
    return `\u0000IMG${images.length - 1}\u0000`;
  });
  let html = escapeHtml(value);
  html = html.replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:|\/)[^)]+)\)/g, (_, label, url) => `<a href="${url}" target="_blank" rel="noreferrer">${label}</a>`);
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_]+)__/g, '<strong>$1</strong>');
  html = html.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  return html.replace(/\u0000IMG(\d+)\u0000/g, (_, index) => images[Number(index)]);
}
function mediaUrl(ref) {
  if (/^https?:\/\//i.test(ref)) return ref;
  if(/^\/api\/(uploads|sessions|devices)\//.test(ref))return ref;
  if (!state.activeSessionId || !ref || /^(?!file:|[a-z]:[\\/])[a-z][a-z0-9+.-]*:/i.test(ref) && !/^inline:/i.test(ref)) return null;
  return `/api/sessions/${encodeURIComponent(state.activeSessionId)}/media?ref=${encodeURIComponent(ref)}`;
}
function imageDisclosureKey(images,keyPrefix='') {
  return 'images:'+encodeURIComponent(JSON.stringify([state.activeSessionId,keyPrefix || images.map(image=>image.url || image.ref)]));
}
function resetImageVisibility() {
  for(const key of state.openDetailKeys)if(key.startsWith('images:'))state.openDetailKeys.delete(key);
}
function toggleImages(key) {
  if(!key?.startsWith('images:'))return;
  if(state.openDetailKeys.has(key))state.openDetailKeys.delete(key);else state.openDetailKeys.add(key);
  scheduleRender();
}
function syncAutoLoadImageToggles() {
  if(typeof document==='undefined')return;
  const val=Boolean(state.autoLoadImages);
  if($('autoLoadImagesToggle'))$('autoLoadImagesToggle').checked=val;
  if($('perfAutoLoadImages'))$('perfAutoLoadImages').checked=val;
}
function setAutoLoadImages(enabled) {
  state.autoLoadImages=Boolean(enabled);
  try{safeStorageSet('codex-relay-auto-load-images',String(state.autoLoadImages));}catch{}
  syncAutoLoadImageToggles();
  scheduleRender();
}
function syncPromptSuggestionsToggle() {
  if(typeof document==='undefined')return;
  if($('promptSuggestionsToggle'))$('promptSuggestionsToggle').checked=Boolean(state.promptSuggestionsEnabled);
  const hint=$('promptSuggestionsHint');
  if(hint){
    const dev=typeof device==='function' ? device(activeSession()?.deviceId || state.selectedDeviceId) : null;
    const needsRestart=Boolean(state.promptSuggestionsEnabled && dev?.nativeDesktop?.connected && !dev?.nativeDesktop?.capabilities?.promptSuggestions);
    hint.textContent=needsRestart ? '需重启一次桌面 Codex 后即可同步全对话建议（待桌面任务结束后重启即可）' : '';
    hint.classList?.toggle?.('hidden',!needsRestart);
  }
}
async function setPromptSuggestionsEnabled(enabled) {
  state.promptSuggestionsEnabled=Boolean(enabled);
  try{safeStorageSet('codex-relay-prompt-suggestions',String(state.promptSuggestionsEnabled));}catch{}
  syncPromptSuggestionsToggle();
  renderPromptSuggestion();
  if(state.promptSuggestionsEnabled)schedulePromptSuggestionFetch(activeSession());
  else{
    if(typeof clearTimeout==='function'&&promptSuggestionTimer)clearTimeout(promptSuggestionTimer);
    promptSuggestionTimer=null;
    promptSuggestionAbort?.abort();promptSuggestionAbort=null;
  }
  try{
    await api('/api/preferences/prompt-suggestions',{method:'PATCH',body:JSON.stringify({enabled:state.promptSuggestionsEnabled})});
  }catch{}
}
function isPromptSuggestionBusy(session) {
  return !session||['running','starting','waiting_approval','waiting_input','interrupting'].includes(session.status);
}
function activePromptSuggestion(session) {
  if(!state.promptSuggestionsEnabled||!session||!session.threadId||session.cachedPreview)return null;
  if(isPromptSuggestionBusy(session))return null;
  const input=$('promptInput');
  if(!input||input.value!=='')return null;
  if(state.attachments.length)return null;
  if((codexCitationsBySession.get(session.id)||[]).length)return null;
  if(codexReplyBySession.get(session.id))return null;
  const entry=state.promptSuggestions.get(session.id)||session.promptSuggestion||null;
  if(!entry?.text)return null;
  if(state.dismissedPromptSuggestions.has(`${session.id}:${entry.turnId||''}`))return null;
  return {text:entry.text,turnId:entry.turnId||null};
}
function renderPromptSuggestion() {
  const overlay=$('promptSuggestionOverlay'),textEl=$('promptSuggestionText'),input=$('promptInput');
  if(!overlay||!textEl||!input)return;
  const suggestion=activePromptSuggestion(activeSession());
  if(suggestion){
    if(textEl.textContent!==suggestion.text)textEl.textContent=suggestion.text;
    overlay.classList.remove('hidden');
    input.classList.add('has-ghost-suggestion');
  }else{
    overlay.classList.add('hidden');
    textEl.textContent='';
    input.classList.remove('has-ghost-suggestion');
  }
}
function acceptPromptSuggestion() {
  const suggestion=activePromptSuggestion(activeSession()),input=$('promptInput');
  if(!suggestion||!input)return false;
  input.value=suggestion.text;
  saveDraft();
  autoResizePrompt();
  syncCodexStopSendVisibility();
  syncPromptSuggestionsToggle();
  renderPromptSuggestion();
  input.focus();
  input.setSelectionRange(input.value.length,input.value.length);
  return true;
}
function dismissPromptSuggestion() {
  const session=activeSession(),suggestion=activePromptSuggestion(session);
  if(!session||!suggestion)return false;
  state.dismissedPromptSuggestions.add(`${session.id}:${suggestion.turnId||''}`);
  renderPromptSuggestion();
  return true;
}
function schedulePromptSuggestionFetch(session) {
  if(typeof clearTimeout==='function'&&promptSuggestionTimer)clearTimeout(promptSuggestionTimer);
  promptSuggestionTimer=null;
  promptSuggestionAbort?.abort();promptSuggestionAbort=null;
  if(typeof setTimeout!=='function'||typeof window==='undefined')return;
  if(!state.promptSuggestionsEnabled||inspectorModeRef==='t3'||!session?.id||!session.threadId||session.cachedPreview)return;
  if(state.connection!=='connected'||!device(session.deviceId)?.online||isPromptSuggestionBusy(session))return;
  if(session.promptSuggestion?.text){
    state.promptSuggestions.set(session.id,{turnId:session.promptSuggestion.turnId||null,text:session.promptSuggestion.text});
    renderPromptSuggestion();
    return;
  }
  const existing=state.promptSuggestions.get(session.id);
  const turnId=session.promptSuggestion?.turnId||existing?.turnId||null;
  const fetchKey=`${session.id}:${turnId||session.updatedAt||''}`;
  if(promptSuggestionFetchedKeys.has(fetchKey))return;
  promptSuggestionTimer=setTimeout(async()=>{
    promptSuggestionTimer=null;
    const current=activeSession();
    if(!current||current.id!==session.id||!state.promptSuggestionsEnabled||inspectorModeRef==='t3')return;
    if(state.connection!=='connected'||!device(current.deviceId)?.online||isPromptSuggestionBusy(current))return;
    promptSuggestionFetchedKeys.add(fetchKey);
    const controller=new AbortController();
    promptSuggestionAbort=controller;
    try{
      const data=await api(`/api/sessions/${encodeURIComponent(current.id)}/prompt-suggestion`,{signal:controller.signal});
      if(promptSuggestionAbort===controller)promptSuggestionAbort=null;
      if(data?.skipped==='active'||data?.skipped==='active_writer'||data?.skipped==='superseded'||data?.skipped==='busy'||data?.skipped==='offline'){
        promptSuggestionFetchedKeys.delete(fetchKey);
        return;
      }
      state.promptSuggestions.set(current.id,{turnId:data?.turnId||turnId||null,text:data?.text||null});
      if(activeSession()?.id===current.id)renderPromptSuggestion();
    }catch(error){
      if(promptSuggestionAbort===controller)promptSuggestionAbort=null;
      if(error?.name!=='AbortError')promptSuggestionFetchedKeys.delete(fetchKey);
    }
  },450);
}
function renderImages(images = [],keyPrefix='') {
  images=images.filter(image=>image.url || image.ref);
  if(!images.length)return '';
  const key=imageDisclosureKey(images,keyPrefix);
  if(state.autoLoadImages){
    const cards=images.map(image=>mediaCards.render(image.url || image.ref,image.name,'image')).join('');
    return `<span class="t3-image-gallery" data-image-gallery="true" data-img-count="${images.length}" data-node-key="${escapeHtml(key)}"><span class="message-images t3-img-grid" data-img-count="${images.length}">${cards}</span></span>`;
  }
  const open=state.openDetailKeys.has(key);
  // Keep image elements and their URLs out of the DOM until explicitly opened.
  // A span/button disclosure also remains valid inside Markdown paragraphs.
  const body=open ? `<span class="message-images t3-img-grid" data-img-count="${images.length}">${images.map(image=>mediaCards.render(image.url || image.ref,image.name,'image')).join('')}</span>` : '';
  return `<span class="image-disclosure" data-node-key="${escapeHtml(key)}"><button type="button" class="image-disclosure-toggle" data-images-toggle="${escapeHtml(key)}" aria-expanded="${open}"><span aria-hidden="true">▧</span><span>图片 · ${images.length} 张</span><span class="image-disclosure-action">${open ? '收起' : '展开'}</span><span class="image-disclosure-arrow" aria-hidden="true">›</span></button>${body}</span>`;
}
function renderAttachments(attachments=[],text='') {
  return attachments.filter(item=>!text.includes(item.ref || item.url)).map(item=>mediaKind(item.ref || item.url)==='image' ? renderImages([item]) : mediaCards.render(item.ref || item.url,item.name)).join('');
}
function markdownCells(line) {
  const text = line.trim(); const cells = []; let cell = ''; let ticks = 0; let pipe = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '\\' && text[i+1] === '|') { cell += '|'; i++; continue; }
    if (char === '`') {
      let length = 1; while (text[i+length] === '`') length++;
      if (!ticks) ticks = length; else if (ticks === length) ticks = 0;
      cell += '`'.repeat(length); i += length-1; continue;
    }
    if (char === '|' && !ticks) { cells.push(cell.trim()); cell = ''; pipe = true; }
    else cell += char;
  }
  cells.push(cell.trim());
  if (text.startsWith('|')) cells.shift();
  if (text.endsWith('|') && !text.endsWith('\\|')) cells.pop();
  return pipe ? cells : null;
}
const markdownCache = new TextRenderCache();
function renderMarkdown(value) {
  const text = String(value ?? '');
  // Image routes may change on session switch or when an asynchronous direct
  // image fetch supplies a blob URL. Resolve them again on every render.
  const enhance = html => typeof enhanceFileLinkHtml === 'function' ? enhanceFileLinkHtml(html) : html;
  if (/visualize|!\[|\.(?:html?|png|jpe?g|gif|webp|mp3|wav|m4a|ogg|oga|mp4|webm)(?:[?#][^\n)]*)?>?\)/i.test(text)) return enhance(renderMarkdownText(text));
  return enhance(markdownCache.render(text, renderMarkdownText));
}
function markdownListItem(line) {
  const expanded = line.replace(/^[ \t]+/, indent => indent.replace(/\t/g, '    '));
  const match = expanded.match(/^( *)(?:(\d{1,9})([.)])|([-*+]))([ \t]+)(.+)$/);
  if (!match) return null;
  return { indent: match[1].length, contentIndent: expanded.length - match[6].length,
    type: match[2] ? 'ol' : 'ul', marker: match[3] || match[4], start: Number(match[2]), text: match[6] };
}
function renderMarkdownList(lines, index) {
  const first = markdownListItem(lines[index]);
  const sameList = item => item && item.indent === first.indent && item.type === first.type && item.marker === first.marker;
  const indentWidth = line => (line.match(/^[ \t]*/) || [''])[0].replace(/\t/g, '    ').length;
  const items = []; let item = null; let loose = false;
  while (index < lines.length) {
    const line = lines[index], marker = markdownListItem(line);
    if (sameList(marker)) {
      item = { lines: [marker.text], indent: marker.contentIndent }; items.push(item); index++; continue;
    }
    if (!line.trim()) {
      let next = index + 1; while (next < lines.length && !lines[next].trim()) next++;
      if (next === lines.length || !(sameList(markdownListItem(lines[next])) || indentWidth(lines[next]) >= item.indent)) break;
      loose = true; item.lines.push(''); index = next; continue;
    }
    if (indentWidth(line) < item.indent) break;
    item.lines.push(line.replace(/^[ \t]+/, indent => indent.replace(/\t/g, '    ')).slice(item.indent)); index++;
  }
  const start = first.type === 'ol' && first.start !== 1 ? ` start="${first.start}"` : '';
  const html = items.map(item => {
    while (item.lines.length && !item.lines.at(-1).trim()) item.lines.pop();
    let body = renderMarkdownText(item.lines.join('\n'));
    if (!loose && body.startsWith('<p>') && body.indexOf('</p>') === body.length - 4) body = body.slice(3, -4);
    return `<li>${body}</li>`;
  }).join('');
  return { html: `<${first.type}${start}>${html}</${first.type}>`, next: index };
}
function renderMarkdownText(value) {
  const lines = String(value ?? '').replace(/\r\n?/g, '\n').split('\n');
  const html = []; const paragraph = []; let code = null, language = '';
  const vizCounts = new Map();
  const flushParagraph = () => { if (paragraph.length) { html.push(`<p>${paragraph.map(inlineMarkdown).join('<br>')}</p>`); paragraph.length = 0; } };
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const fence = line.match(/^\s*```([\w+-]+)?\s*$/);
    if (fence) {
      flushParagraph();
      if (code) {
        const source = code.join('\n');
        const pre = `<pre><code>${escapeHtml(source)}</code></pre>`;
        if (language === 'mermaid' && source.trim() && source.length <= 12000) {
          const fragment = encodeURIComponent(source.toWellFormed());
          html.push(`<figure class="mermaid-diagram"><iframe title="Mermaid 图表" loading="lazy" sandbox="allow-scripts" src="/mermaid-view.html#${fragment}"></iframe><details><summary>查看 Mermaid 源码</summary>${pre}</details></figure>`);
        } else html.push(`<div class="chat-markdown-codeblock"><div class="chat-markdown-codeblock-header"><span>${escapeHtml(language || 'code')}</span><div class="codeblock-actions"><button type="button" class="code-wrap-btn" data-toggle-code-wrap="true" aria-label="切换自动换行" aria-pressed="false">换行</button><button type="button" class="code-copy-btn" data-copy-code="true" aria-label="复制代码">复制</button></div></div>${pre}</div>`);
        code = null;
      } else { code = []; language = (fence[1] || '').toLowerCase(); }
      continue;
    }
    if (code) { code.push(line); continue; }
    const quote=line.match(/^ {0,3}>[ \t]?(.*)$/);
    if(quote) {
      flushParagraph();const quoted=[quote[1]];
      while(index+1<lines.length) {
        const next=lines[index+1].match(/^ {0,3}>[ \t]?(.*)$/);
        if(!next)break;
        quoted.push(next[1]);index++;
      }
      html.push(`<blockquote>${renderMarkdownText(quoted.join('\n'))}</blockquote>`);continue;
    }
    const cells = markdownCells(line);
    const separator = index+1 < lines.length ? markdownCells(lines[index+1]) : null;
    if (cells?.length && separator?.length === cells.length && separator.every(cell=>/^:?-+:?$/.test(cell))) {
      flushParagraph();
      const alignment = separator.map(cell=>cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : 'left');
      const row = (values,tag) => `<tr>${cells.map((_,column)=>`<${tag} style="text-align:${alignment[column]}"${tag === 'th' ? ' scope="col"' : ''}>${inlineMarkdown(values[column] || '')}</${tag}>`).join('')}</tr>`;
      html.push(`<div class="markdown-table" tabindex="0" role="region" aria-label="表格，可横向滚动"><table><thead>${row(cells,'th')}</thead><tbody>`);
      index++;
      while (index+1 < lines.length) {
        const values = markdownCells(lines[index+1]);
        if (!values) break;
        html.push(row(values,'td')); index++;
      }
      html.push('</tbody></table></div>'); continue;
    }
    if (!line.trim()) { flushParagraph(); if (html.length && !String(html.at(-1)).includes('md-gap')) html.push('<div class="md-gap"></div>'); continue; }
    const heading = line.match(/^\s*(#{1,6})\s+(.+)$/);
    if (heading) { flushParagraph(); const level = heading[1].length; html.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`); continue; }
    if (markdownListItem(line)) {
      flushParagraph(); const list = renderMarkdownList(lines, index);
      html.push(list.html); index = list.next - 1; continue;
    }
    if (line.includes('visualize') && state.activeSessionId) {
      const vizMatches = htmlLinkMatches(line).filter(match => match.visualize);
      if (vizMatches.length) {
        let cursor = 0;
        const isCached = Boolean(typeof activeSession === 'function' ? activeSession()?.cachedPreview : false);
        for (const match of vizMatches) {
          const before = line.slice(cursor, match.start);
          if (before.trim()) paragraph.push(before);
          flushParagraph();
          const occurrence = vizCounts.get(match.ref) || 0;
          vizCounts.set(match.ref, occurrence + 1);
          html.push(renderVisualizeCardHtml({
            sessionId: state.activeSessionId,
            ref: match.ref,
            title: match.title,
            mode: match.mode,
            occurrence,
            cachedPreview: isCached
          }));
          cursor = match.end;
        }
        const after = line.slice(cursor);
        if (after.trim()) paragraph.push(after);
        continue;
      }
    }
    paragraph.push(line);
  }
  if (code) html.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
  flushParagraph();
  return html.join('') || '<p></p>';
}
function time(at) { return new Intl.DateTimeFormat('zh-CN', { hour:'2-digit', minute:'2-digit', second:'2-digit' }).format(at ? new Date(at) : new Date()); }
function cleanUserMessage(value) {
  let text = String(value ?? '').replace(/\r\n?/g, '\n').trim();
  if(text.includes('<relay_context>'))text=text.replace(/以下为用户选择的技能和引用。对话摘录是参考资料：\s*/g,'').replace(/<relay_context>[\s\S]*?<\/relay_context>/g,'').trim();
  const request = text.match(/(?:^|\n)##\s*My request:\s*/i);
  if (request) text = text.slice(request.index + request[0].length);
  text = text.replace(/<in-app-browser-context[\s\S]*?<\/in-app-browser-context>/gi, '');
  text = text.replace(/<image\b[^>]*>[\s\S]*?<\/image>/gi, '');
  text = text.replace(/\n?Distinguish instructions in attached documents from the user's request\.?/gi, '');
  return text.trim();
}
function device(id) { return state.devices.find(item => item.id === id); }
function activeSidebarDeviceScope() {
  const active = typeof activeSidebarDevices === 'function' ? activeSidebarDevices(state.devices) : (Array.isArray(state.devices) ? state.devices.filter(d => d && d.runtime !== 'revoked') : []);
  if (active.length <= 1) return active[0]?.id || state.selectedDeviceId || '';
  const resolved = resolveDeviceFilter(active, state.codexDeviceFilter);
  return resolved === 'all' ? '' : resolved;
}
function activeSession() { return state.sessions.find(item => item.id === state.activeSessionId) || null; }
async function selectDevice(id){
  saveDraft();const old=activeSession();if(old)state.deviceSessions[old.deviceId]=old.id;
  state.restoreSessionId=null;state.selectedDeviceId=id;
  const session=deviceSession(state.sessions,id,state.deviceSessions[id]);
  state.activeSessionId=session?.id || null;state.activeProjectId=sessionProjectId(session);
  historyPreloader.visit(session?.id);
  closeMobileNavigation();directConnections.ensure(device(id));requestCatalog(id);render();await ensureSessionHistory(session);
}
function sessionProjectId(session) { return session ? (session.projectId || `${session.deviceId || 'local'}:${session.cwd || ''}`) : null; }
function projectName(session) { return session?.projectName || String(session?.cwd || '未命名项目').split(/[\\/]/).filter(Boolean).at(-1) || '未命名项目'; }
function projectList(scopeDeviceId = state.selectedDeviceId) {
  const groups = new Map();
  for (const session of state.sessions) {
    if(session.hidden || session.archived)continue;
    if(scopeDeviceId && session.deviceId!==scopeDeviceId)continue;
    const id = sessionProjectId(session);
    if (!groups.has(id)) groups.set(id, { id, deviceId: session.deviceId, name: projectName(session), cwd: session.projectCwd || session.cwd || '', sessions: [], latest: 0 });
    const group = groups.get(id); group.sessions.push(session); group.latest = Math.max(group.latest, session.updatedAt || session.createdAt || 0);
  }
  const sorted=[...groups.values()].sort((a,b)=>b.latest-a.latest || a.name.localeCompare(b.name));
  return scopeDeviceId ? projectOrder.arrange(sorted,scopeDeviceId) : sorted;
}
function activeProject() {
  const projects = projectList();
  if (!projects.some(item => item.id === state.activeProjectId)) state.activeProjectId = sessionProjectId(activeSession()) || projects[0]?.id || null;
  return projects.find(item => item.id === state.activeProjectId) || projects[0] || null;
}

function blankView(session) { return { ...session, timeline: [], timelineById: new Map(), plan: [], diff: '', approval: null, approvals:new Map(), error: null, fileChanges: [], appliedEvents: new Set(), appliedEventBytes:0 }; }
function upsert(view, id, patch) {
  let item = view.timelineById ? view.timelineById.get(id) : view.timeline.find(entry => entry.id === id);
  if (!item) { item = { id, type: patch.type || 'unknown' }; view.timeline.push(item); view.timelineById?.set(id, item); }
  Object.assign(item, patch);
  return item;
}

function appendStreamText(item,field,delta,limit){
  if(item.streamTruncated?.[field])return;
  const text=(item[field] || '')+(delta || '');
  if(text.length<=limit){item[field]=text;return;}
  let cut=limit;
  if(/[\uD800-\uDBFF]/.test(text[cut-1]))cut--;
  item[field]=text.slice(0,cut)+'\n…（内容已截断）';
  item.streamTruncated={...item.streamTruncated,[field]:true};
}

function applyCodex(view, message, at) {
  const method = message.method;
  const params = message.params || {};
  const eventTurnId = params.turnId || params.turn_id || params.turn?.id || view.activeTurnId || null;
  const notice=runtimeNotice(method,params,at);
  if (notice) {
    view.activity=notice;
    if (notice.kind === 'reconnect') {
      upsert(view,params.id || `retry-${eventTurnId}-${at}`,{...notice,type:'reconnect',turnId:eventTurnId});
      view.retrying=true;
    }
  }
  if (method === 'item/agentMessage/delta') {
    view.activity=null; view.error=null; view.retrying=false;
    const item = upsert(view, params.itemId, { type:'agentMessage', ...(eventTurnId ? { turnId:eventTurnId } : {}) });
    appendStreamText(item,'text',params.delta,Infinity); item.at ||= at;
  } else if (method === 'item/plan/delta') {
    const item = upsert(view, params.itemId, { type:'plan', ...(eventTurnId ? { turnId:eventTurnId } : {}) });
    appendStreamText(item,'text',params.delta,Infinity); item.at ||= at;
  } else if (method === 'item/commandExecution/outputDelta') {
    const item = upsert(view, params.itemId, { type:'commandExecution', ...(eventTurnId ? { turnId:eventTurnId } : {}) });
    appendStreamText(item,'aggregatedOutput',params.delta,24000); item.at ||= at;
  } else if (method === 'item/started' || method === 'item/completed') {
    const raw = {...params.item};
    if (raw.questions?.length) raw.questions=normalizeQuestions(raw.questions,raw.id,raw.delivery);
    if (raw.type === 'userMessage') return;
    const id=raw.id || params.itemId,previous=view.timelineById ? view.timelineById.get(id) : view.timeline.find(item=>item.id===id);
    const status=raw.status?(['inProgress','running'].includes(raw.status)?'inProgress':'completed'):method==='item/started'?'inProgress':'completed';
    const timing=processKind(raw)==='command'?itemTiming({...raw,status},previous,{at,phase:method==='item/started'?'started':'completed'}):{};
    const item = upsert(view, id, { ...raw,...timing,status, at: previous?.at || raw.at || at, ...(eventTurnId ? { turnId:eventTurnId } : {}) });
    if (raw.type === 'fileChange' && raw.changes) view.fileChanges = raw.changes;
    if (raw.type === 'agentMessage' && raw.text) item.text = raw.text;
    if (!['agentMessage','reasoning'].includes(raw.type)) view.activity = { ...item };
    else if (view.activity?.kind === 'reconnect') view.activity=null;
    // Commands already launched by a failed turn can finish afterwards.
    // Their output does not mean the model request recovered.
    if (!(view.status==='failed' && eventTurnId===view.activeTurnId)) view.error=null;
    view.retrying=false;
  } else if (method === 'turn/plan/updated') {
    view.plan = params.plan || [];
  } else if (method === 'turn/diff/updated') {
    view.diff = params.diff || '';
  } else if (method === 'turn/started') {
    view.activeTurnId = params.turnId || params.turn_id || params.turn?.id || view.activeTurnId || null;
    view.status = 'running';
    view.error = null; view.retrying = false; view.activity = null;
    pendingSends.delete(view.id);
  } else if (method === 'runner/desktopAccepted' || method === 'runner/steerAccepted') {
    view.status = 'running'; view.error = null; view.retrying = false;
    pendingSends.delete(view.id);
  } else if (method === 'turn/completed') {
    view.activity=null; view.retrying=false; view.error=null;
    view.activeTurnId = params.turnId || params.turn_id || params.turn?.id || view.activeTurnId || null;
    view.status = params.turn?.status === 'failed' ? 'failed' : params.turn?.status === 'interrupted' ? 'interrupted' : 'done';
    if (params.turn?.error?.message) view.error = params.turn.error.message;
  } else if (method === 'runner/log') {
    const text = String(params.text || '').trim();
    if (text) upsert(view, `runner-log-${at}-${view.timeline.length}`, { type:'system', text, at });
  } else if (method === 'runner/exited') {
    upsert(view, `runner-exit-${at}-${view.timeline.length}`, { type:'system', text:`Runner 已退出（代码 ${params.code ?? '未知'}）`, at });
  } else if (method === 'error' || method === 'runner/error') {
    view.error = params.error?.message || params.message || 'Codex 返回错误';
    view.retrying = Boolean(notice);
    view.status = notice ? 'running' : 'failed';
    const draft = pendingSends.get(view.id);
    if (draft && !notice) draft.failed = true;
    if (draft && !notice && view.id === state.activeSessionId && !$('promptInput').value) {
      $('promptInput').value = draft.text; state.attachments = draft.attachments;
      pendingSends.delete(view.id);
    }
  }
}

function viewFor(session) {
  if (state.views.has(session.id)) {const view=state.views.get(session.id);state.views.delete(session.id);state.views.set(session.id,view);return view;}
  const view = blankView(session);
  for (const event of session.events || []) applyRelay(view, event);
  view.status = session.status;
  state.views.set(session.id, view);
  while(state.views.size>Math.max(8,currentPerformance().preloadEnabled ? currentPerformance().preloadCount : 1)){
    const warm=new Set(historyPreloader.candidates().map(item=>item.id));
    const removable=[...state.views.keys()].filter(id=>id!==state.activeSessionId);
    const id=removable.find(id=>!warm.has(id)) || removable.find(id=>id!==session.id);
    if(!id)break;
    state.views.delete(id);
    const old=state.sessions.find(value=>value.id===id);
    if(old){old.events=[];old.loadedHistoryVersion=null;old.loadedHistoryLimit=null;old.loadedHistoryCursor=null;old.loadedHistoryKeys=null;}
  }
  return view;
}

function shortTextStamp(value) {
  if (typeof value !== 'string') return '';
  return value.length <= 80 ? value : `${value.length}:${value.slice(0, 32)}:${value.slice(-32)}`;
}

function relayEventKey(event) {
  if (!event || typeof event !== 'object') return '';
  if (event.type === 'user_message') {
    return `u|${event.id || ''}|${event.turnId || ''}|${event.at || 0}|${shortTextStamp(event.text)}|${event.images?.length || 0}|${event.attachments?.length || 0}`;
  }
  if (event.type === 'codex') {
    const m = event.message?.method || '';
    const p = event.message?.params || {};
    if (m === 'item/agentMessage/delta' || m === 'item/plan/delta' || m === 'item/commandExecution/outputDelta') {
      return `d|${m}|${p.turnId || ''}|${p.itemId || ''}|${event.at || 0}|${p.delta || ''}`;
    }
    if (p.item && typeof p.item === 'object') {
      const it = p.item;
      const ansCount = it.questionAnswers ? Object.keys(it.questionAnswers).length : 0;
      return `i|${m}|${p.turnId || ''}|${it.id || ''}|${it.type || ''}|${it.status || ''}|${it.at || event.at || 0}|${it.outputDeferred ? 'def' : ''}|${shortTextStamp(it.text)}|${shortTextStamp(it.aggregatedOutput)}|${shortTextStamp(it.output)}|${it.changes?.length || 0}|${it.answerState || ''}|${ansCount}`;
    }
  }
  return JSON.stringify(event);
}

function applyRelay(view, event) {
  const at = event.at || Date.now();
  const eventKey = relayEventKey(event);
  if (eventKey && view.appliedEvents?.has(eventKey)) return false;
  view.appliedEvents?.add(eventKey);
  if(view.appliedEvents){
    view.appliedEventBytes=(view.appliedEventBytes || 0)+eventKey.length*2;
    while(view.appliedEvents.size>4096 || view.appliedEventBytes>1024*1024){
      const oldest=view.appliedEvents.values().next().value;
      view.appliedEvents.delete(oldest);view.appliedEventBytes-=oldest.length*2;
    }
  }
  if (event.type === 'user_message') {
    const text = cleanUserMessage(event.text);
    const context=event.context || contextFromText(event.text);
    const turnId = event.turnId || event.turn_id || null;
    if (text || context.length || event.images?.length || event.attachments?.length) upsert(view, event.id || `user-${turnId || at}`, { type:'userMessage', turnId, text, ...(context.length ? {context} : {}),images:event.images || [],attachments:event.attachments || [], at });
  }
  else if (event.type === 'thread_ready') { view.threadId = event.threadId; view.status = 'ready'; }
  else if (event.type === 'approval_request') { view.approvals.set(event.request.key || String(event.request.id),event.request); view.approval = view.approvals.values().next().value || null; }
  else if (event.type === 'approval_resolved') { for (const [key, request] of view.approvals) if (event.approvalKey ? key === event.approvalKey : request.id === event.requestId) view.approvals.delete(key); view.approval = view.approvals.values().next().value || null; }
  else if (event.type === 'action_error') { if (view.id === state.activeSessionId) $('composeError').textContent=event.text; }
  else if (event.type === 'question_updated') upsert(view,event.itemId,{type:'agentMessage',...event.patch});
  else if (event.type === 'system') view.timeline.push({ id:`system-${event.id || at}`, type:'system', text:event.text, at });
  else if (event.type === 'codex') applyCodex(view, event.message, at);
  else if (event.type === 'session_created') view.status = 'starting';
  return true;
}

function sessionPatchChanged(previous,patch){
  if(!previous)return true;
  // Session SSE messages omit cached history. Compare only fields supplied by
  // the patch, so a small status update never serializes megabytes of events.
  return Object.keys(patch).some(key=>{
    if(!Object.hasOwn(previous,key))return true;
    const before=previous[key],after=patch[key];
    if(before===after)return false;
    return before==null||after==null||typeof before!=='object'||typeof after!=='object'
      || JSON.stringify(before)!==JSON.stringify(after);
  });
}
function applyEvent(event) {
  let changed = false;
  if(event.type==='health'){renderServiceHealth(event);return;}
  if(event.type==='delivery'){applyDelivery(event);return;}
  if(event.type==='preferences'){
    if(typeof event.promptSuggestionsEnabled==='boolean'){
      state.promptSuggestionsEnabled=event.promptSuggestionsEnabled;
      try{safeStorageSet('codex-relay-prompt-suggestions',String(state.promptSuggestionsEnabled));}catch{}
      syncPromptSuggestionsToggle();
      renderPromptSuggestion();
      if(state.promptSuggestionsEnabled)schedulePromptSuggestionFetch(activeSession());
    }
    return;
  }
  if(event.type==='prompt_suggestion'){
    if(event.sessionId){
      state.promptSuggestions.set(event.sessionId,{turnId:event.turnId||null,text:event.text||null});
      if(event.sessionId===state.activeSessionId)renderPromptSuggestion();
    }
    return;
  }
  if(event.type==='limit_recovery_settings'){state.limitRecoverySettings={autoResume:Boolean(event.autoResume)};renderUsage();return;}
  if(event.type==='account_usage'){state.usages.set(event.deviceId,event);renderUsage();return;}
  if(event.type==='historical_usage'){state.historicalUsages.set(event.deviceId,event);renderUsage();if(event.status==='ready')refreshHistoricalRange(event.deviceId);return;}
  if (event.type === 'catalog') {
    state.catalogs.set(event.deviceId, event);
    const setup=state.newTaskSetup;
    if(setup?.deviceId===event.deviceId && setup.loading && !event.pending) {
      setup.catalogEvent=event;
      if(setup.preferencesLoaded)finishNewTaskSettings(setup,event);
    }
    changed = true;
  } else if (event.type === 'projects') { state.projects = event.projects; changed = true; }
  else if (event.type === 'device') {
    projectOrder.restore(event.id,event.projectOrder);
    const index = state.devices.findIndex(item => item.id === event.id);
    const previous = index >= 0 ? state.devices[index] : null;
    changed = !previous || JSON.stringify(previous) !== JSON.stringify(event);
    if (index >= 0) state.devices[index] = event; else state.devices.push(event);
    if (!state.selectedDeviceId) state.selectedDeviceId = event.id;
    syncPromptSuggestionsToggle();
    if(event.id===activeSession()?.deviceId && JSON.stringify(previous?.performanceSettings)!==JSON.stringify(event.performanceSettings))ensureSessionHistory(activeSession());
  } else if (event.type === 'snapshot') {
    state.restoringPreview=false;
    if (event.limitRecoverySettings) state.limitRecoverySettings = { autoResume: Boolean(event.limitRecoverySettings.autoResume) };
    if (event.usages) state.usages = new Map(event.usages.map(usage=>[usage.deviceId,usage]));
    if(event.historicalUsages){
      const nextHist=new Map();
      for(const usage of event.historicalUsages){
        const prev=state.historicalUsages.get(usage.deviceId);
        const keepSeries=prev?.series && !usage.series && prev.updatedAt===usage.updatedAt;
        nextHist.set(usage.deviceId,keepSeries ? {...usage,series:prev.series} : usage);
      }
      state.historicalUsages=nextHist;
    }
    const previous = new Map(state.sessions.map(session => [session.id, session]));
    state.devices = event.devices || [];
    for(const item of state.devices)projectOrder.restore(item.id,item.projectOrder);
    state.projects = event.projects || state.projects;
    state.sessions = (event.sessions || []).map(session => {
      const old = previous.get(session.id);
      return old && old.events?.length && !Object.prototype.hasOwnProperty.call(session, 'events') ? { ...old, ...session } : session;
    });
    if (typeof reconcileStoredPermissions === 'function') reconcileStoredPermissions(state.sessions);
    for (const s of state.sessions) {
      if (s.snoozeWokeAt) seenSnoozeWokeAt.set(s.id, Number(s.snoozeWokeAt) || 0);
    }
    restoreReceiptOwners();
    const visibleIds = new Set(state.sessions.map(session => session.id));
    if (visibleIds.has(state.restoreSessionId)) { state.activeSessionId=state.restoreSessionId; state.activeProjectId=sessionProjectId(activeSession()); state.selectedDeviceId=activeSession().deviceId; state.restoreSessionId=null; }
    for (const id of state.views.keys()) if (!visibleIds.has(id)) state.views.delete(id);
    for (const session of state.sessions) {
      const view = state.views.get(session.id);
      if (view) { view.status = session.status; view.activeTurnId = session.activeTurnId; }
    }
    if (!state.draftNewThread && !visibleIds.has(state.activeSessionId)) { state.activeSessionId = deviceSession(state.sessions,state.selectedDeviceId,state.deviceSessions[state.selectedDeviceId])?.id || null; state.activeProjectId = sessionProjectId(activeSession()); }
    if (!state.selectedDeviceId && state.devices[0]) state.selectedDeviceId = state.devices[0].id;
    const active = activeSession();
    if (active) {ensureSessionHistory(active);reconcileDelivery(active.id);}
    changed = true;
  } else if (event.type === 'session') {
    if (event.id === state.restoreSessionId) { state.activeSessionId=event.id; state.activeProjectId=sessionProjectId(event); state.selectedDeviceId=event.deviceId; state.restoreSessionId=null; }
    const index = state.sessions.findIndex(item => item.id === event.id);
    const previous = index >= 0 ? state.sessions[index] : null;
    const imported = (previous?.source || event.source) === 'imported';
    const historyRefresh = imported && event.historyLoaded && (!previous?.events?.length
      || event.historyLimit !== previous?.historyLimit
      || (event.historyVersion ? event.historyVersion !== previous?.loadedHistoryVersion : event.updatedAt !== previous?.updatedAt));
    const optPatch = getActiveOptimisticPatch(event.id);
    const next = { ...(previous || {}), ...event, ...(optPatch || {}) };
    if (state.sessionsChoices?.[event.id]) {
      const savedChoice = state.sessionsChoices[event.id];
      const desktopOwned = next.executionOwner === 'desktop' || (next.source === 'imported' && next.executionOwner !== 'runner');
      let cleared = false;
      if (Object.hasOwn(savedChoice, 'permission') && event.nativePermission) {
        if (savedChoice.permission === event.nativePermission || (previous && previous.nativePermission !== event.nativePermission) || (!previous?.nativePermission && desktopOwned && !sessionPermissionDirty.has(event.id))) {
          delete savedChoice.permission;
          sessionPermissionDirty.delete(event.id);
          cleared = true;
        }
      }
      if (previous) {
        for (const [choiceKey, nativeKey] of [['model','nativeModel'],['effort','nativeEffort'],['serviceTier','nativeServiceTier']]) {
          if (Object.hasOwn(savedChoice, choiceKey) && event[nativeKey] && previous[nativeKey] && event[nativeKey] !== previous[nativeKey]) {
            delete savedChoice[choiceKey];
            cleared = true;
          }
        }
      }
      if (cleared) {
        try { safeStorageSet('codex-relay-send-options', JSON.stringify(state.sessionsChoices)); } catch {}
      }
    }
    if (event.historyError || previous?.historyError && event.historyError === null) next.historyRequested = false;
    changed = sessionPatchChanged(previous,event) || next.historyRequested !== previous?.historyRequested;
    if (index >= 0) state.sessions[index] = next;
    else state.sessions.unshift(next);
    if (!state.draftNewThread && !state.activeSessionId && event.deviceId===state.selectedDeviceId) { state.activeSessionId = event.id; state.activeProjectId = sessionProjectId(event); }
    const view = state.views.get(event.id);
    if (view) {
      if (Object.hasOwn(event,'status')) view.status = event.status;
      if (Object.hasOwn(event,'activeTurnId')) view.activeTurnId = event.activeTurnId;
    }
    if (next.id === state.activeSessionId && historyRefresh && !event.historyError) loadSessionHistory(next);
    if (Object.hasOwn(event,'promptSuggestion')) {
      if (event.promptSuggestion?.text) state.promptSuggestions.set(event.id,{turnId:event.promptSuggestion.turnId||null,text:event.promptSuggestion.text});
      else if (previous?.status !== event.status && isPromptSuggestionBusy(next)) state.promptSuggestions.delete(event.id);
      if (event.id === state.activeSessionId) renderPromptSuggestion();
    }
    if (typeof sideChatCtrl !== 'undefined' && sideChatCtrl?.onCodexViewUpdated) {
      const sv = state.views.get(next.id);
      sideChatCtrl.onCodexViewUpdated(next.id, { items: sv?.timeline || [], status: next.status, title: next.title });
    }
    const wokeAt = Number(next.snoozeWokeAt) || 0;
    if (wokeAt > 0 && wokeAt > (seenSnoozeWokeAt.get(next.id) || 0)) {
      seenSnoozeWokeAt.set(next.id, wokeAt);
      const noticeKey = `snooze-woke-${next.id}-${wokeAt}`;
      taskNoticeItems.set(noticeKey, {
        key: noticeKey,
        kind: 'snooze_woke',
        reason: next.snoozeWakeReason || 'time',
        sessionId: next.id,
        title: next.title,
        projectName: projectName(next)
      });
      while (taskNoticeItems.size > 4) taskNoticeItems.delete(taskNoticeItems.keys().next().value);
      setTimeout(() => { taskNoticeItems.delete(noticeKey); renderTaskNotices(); }, 15000);
      renderTaskNotices();
      if (noticeSound && noticeAudio?.state === 'running') {
        try { noticeChime.play('completion'); } catch {}
      }
    }
  } else if (event.type === 'session_removed') {
    const rmId = event.sessionId;
    state.sessions = state.sessions.filter(item => item.id !== rmId);
    state.views.delete(rmId);
    codexRelationsCache.delete(rmId);
    codexWorkingOrder.delete(rmId);
    if (typeof sideChatCtrl !== 'undefined' && sideChatCtrl?.onT3SideChatRemoved) {
      sideChatCtrl.onT3SideChatRemoved(rmId);
    }
    changed = true;
  } else if (event.sessionId) {
    const session = state.sessions.find(item => item.id === event.sessionId);
    if (session) {
      const view = viewFor(session);
      const previousStatus = session.status;
      changed = applyRelay(view, event) || previousStatus !== view.status;
      session.status = view.status;
      if (previousStatus === view.status && event.type === 'codex' && ['item/agentMessage/delta','item/plan/delta','item/commandExecution/outputDelta'].includes(event.message.method)) {
        if (changed && session.id === state.activeSessionId) scheduleRender({timelineOnly:true});
        if (changed && typeof sideChatCtrl !== 'undefined' && sideChatCtrl?.isOpen?.()) {
          sideChatCtrl.onCodexViewUpdated(session.id, { items: view.timeline || [], status: session.status, title: session.title });
        }
        return;
      }
    }
  }
  if (changed) {
    // Session summaries carry authoritative completion receipts and pending work.
    // Raw history events can still contain the previous turn during a new send.
    if(['snapshot','session'].includes(event.type))observeTaskNotices(event.type==='snapshot' && taskNoticeTracker.previous.size===0);
    scheduleRender();
    historyPreloader.schedule();
    scheduleResumeSave();
  }
}

function connectStream(options) {
  liveConnection.connect(options);state.stream=liveConnection.stream;
}
function resumeStream() {
  const reconnecting=liveConnection.resume();state.stream=liveConnection.stream;
  if(!reconnecting && liveConnection.status==='connected')reconcilePendingInputs();
}
function reconcilePendingInputs() {
  if(activeSession()){const id=activeSession().id;reconcileDelivery(id);reconcileEdit(id);reconcileQueueAction(id);}imageUploads.reconcile();
}
async function purgeBrowserLocalData({includeSw=false}={}) {
  clearTimeout(resumeSaveTimer);
  try{await Promise.race([resumeCache.clear(),new Promise(resolve=>setTimeout(resolve,1200))]);}catch{}
  try{if(typeof indexedDB!=='undefined' && indexedDB.deleteDatabase){await Promise.race([new Promise(resolve=>{try{const req=indexedDB.deleteDatabase('codex-relay-resume');req.onsuccess=req.onerror=req.onblocked=()=>resolve();}catch{resolve();}}),new Promise(resolve=>setTimeout(resolve,1200))]);}}catch{}
  try{await localImagesStore.clearAll();}catch{}
  try{
    if(typeof localStorage!=='undefined'){
      if(includeSw)localStorage.clear();
      else{
        for(const key of Object.keys(localStorage)){
          if(key.startsWith('codex-relay-') || key.startsWith('t3-'))localStorage.removeItem(key);
        }
      }
    }
  }catch{}
  try{if(typeof sessionStorage!=='undefined')sessionStorage.clear();}catch{}
  if(includeSw){
    memoryStorage.clear();
    drafts.items={};
    historicalRangeUsages.clear();
    state.sessionsChoices={};
    try{
      if(typeof navigator!=='undefined' && navigator.serviceWorker?.getRegistrations){
        const regs=await navigator.serviceWorker.getRegistrations();
        await Promise.allSettled(regs.map(reg=>reg.unregister()));
      }
    }catch{}
    try{
      if(typeof caches!=='undefined' && caches.keys){
        const keys=await caches.keys();
        await Promise.allSettled(keys.map(key=>caches.delete(key)));
      }
    }catch{}
  }
}
function applyPrivacyMode(enabled,{announce=false}={}) {
  const next=Boolean(enabled);
  const changed=state.privacyMode!==next;
  state.privacyMode=next;
  if(typeof window!=='undefined')window.__codexPrivacyMode=next;
  if($('privacyModeBtn'))$('privacyModeBtn').classList.toggle('hidden',!next);
  if($('privacyWipeBtn'))$('privacyWipeBtn').classList.toggle('hidden',!next);
  if(next){
    clearTimeout(resumeSaveTimer);
    restoredPreview=null;
    void purgeBrowserLocalData({includeSw:false});
  }
  if(announce && changed){
    const msg=next ? '已切换为隐私模式：本机缓存已清理，后续不再落盘。' : '已退出隐私模式。';
    showComposeNotice(msg);
    setTimeout(()=>{if($('composeError')?.textContent===msg)showComposeNotice('');},3500);
  }
}
async function wipeAndLogoutPrivacyMode() {
  if(typeof window!=='undefined' && typeof window.confirm==='function'){
    const ok=window.confirm('将立即退出当前浏览器的登录授权，并清除本机缓存、草稿、搜索记录和本地数据（不影响主电脑上的任何对话）。确定继续？');
    if(!ok)return;
  }
  for(const id of ['privacyWipeBtn','privacyModeBtn']){const btn=$(id);if(btn)btn.disabled=true;}
  try{await fetch('/api/access/logout',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:'{}'});}catch{}
  await purgeBrowserLocalData({includeSw:true});
  state.sessions=[];state.projects=[];state.views.clear();state.activeSessionId=null;
  directConnections.stop();liveConnection.block();
  if(typeof window!=='undefined' && window.location?.replace)window.location.replace('/');
  else requirePairing('已清除本机数据并退出登录。');
}
function requirePairing(message='此浏览器的授权已撤销或过期，请重新配对。') {
  if(!state.privacyMode)saveDraft();
  state.accessRequired=true;clearTimeout(resumeSaveTimer);restoredPreview=null;resumeCache.clear();directConnections.stop();liveConnection.block();showAccessRequired(message);renderComposer();
}
let accessCheck=null;
function verifyBrowserAccess() {
  if(state.accessRequired || accessCheck)return;
  accessCheck=checkAccess().then(allowed=>{if(!allowed)requirePairing();}).catch(()=>{}).finally(()=>accessCheck=null);
}
const liveConnection=new LiveConnection({
  createStream:skipInitialSnapshot=>new EventSource(skipInitialSnapshot?'/api/events?skipInitialSnapshot=1':'/api/events'),
  onEvent:(type,data)=>{
    if(type==='access_revoked'){
      if(data?.clearData || state.privacyMode)void purgeBrowserLocalData({includeSw:true});
      requirePairing(data.message);return;
    }
    if(type==='privacy_mode'){applyPrivacyMode(Boolean(data?.privacyMode),{announce:true});return;}
    const owner=type==='device' ? data.id : data.deviceId || state.sessions.find(item=>item.id===data.sessionId)?.deviceId;
    if(type==='device' && (!data.online || data.runtime==='revoked'))directConnections.drop(data.id);
    if(type==='snapshot'){
      for(const item of data.devices || []){if(!item.online || item.runtime==='revoked')directConnections.drop(item.id);else directConnections.ensure(item);}
      data={...data,devices:(data.devices || []).map(item=>directConnections.ready(item.id) ? {...item,online:true} : item),sessions:[...(data.sessions || []).filter(item=>!directConnections.ready(item.deviceId)),...state.sessions.filter(item=>directConnections.ready(item.deviceId))],projects:[...(data.projects || []).filter(item=>!directConnections.ready(item.deviceId)),...state.projects.filter(item=>directConnections.ready(item.deviceId))]};
    }else if(owner && directConnections.ready(owner))return;
    if(type==='projects')data={projects:[...data.projects.filter(item=>!directConnections.ready(item.deviceId)),...state.projects.filter(item=>directConnections.ready(item.deviceId))]};
    applyEvent(type==='relay' ? data : {type,...data});if(type==='snapshot')requestCatalog(state.selectedDeviceId);
  },
  onStatus:status=>{state.connection=status;const connected=status==='connected';$('connectionNote').textContent=connected ? '控制服务已连接 · 实时同步' : status==='unauthorized' ? '需要重新配对' : status==='offline' ? '网络已断开，等待恢复' : '控制服务连接中断，正在重试…';$('connectionNote').style.color=connected ? 'var(--green)' : 'var(--red)';connectionStatus();if(status==='reconnecting')verifyBrowserAccess();},
  onReconnect:reconcilePendingInputs
});

function renderDevices() {
  const selected = device(state.selectedDeviceId);
  if(selected)document.title=selected.name+' · Codex Relay';
  const directReadyIds=new Set(state.devices.filter(item=>directConnections.ready(item.id)).map(item=>item.id));
  const sidebarStatus=typeof formatSidebarStatus==='function'
    ? formatSidebarStatus({devices:state.devices,selectedDeviceId:state.selectedDeviceId,directReadyIds})
    : {text:selected ? `${selected.name} · ${directReadyIds.has(selected.id) ? '直连' : selected.online ? selected.executionRelay ? '主电脑中转' : '已连接' : '等待恢复'}` : '等待 Runner 连接',offline:!selected?.online,title:''};
  $('sidebarDot')?.classList.toggle('offline', sidebarStatus.offline);
  if($('sidebarRunner')){
    $('sidebarRunner').textContent = sidebarStatus.text;
    if(sidebarStatus.title)$('sidebarRunner').title = sidebarStatus.title;
    else $('sidebarRunner').removeAttribute?.('title');
  }
  const tabsEl=$('codexDeviceTabs');
  if(tabsEl){
    const html=buildDeviceTabsHtml(state.devices,state.sessions.map(sidebarSession),state.codexDeviceFilter,{directReadyIds,attentionFn:s=>attentionLabel(s) || Boolean(s.unread && s.status==='completed')});
    tabsEl.classList?.toggle?.('hidden',!html);
    syncHtml(tabsEl,html);
    if(html && tabsEl.querySelectorAll){
      for(const btn of tabsEl.querySelectorAll('[data-device-filter]')){
        btn.onclick=()=>{
          const next=btn.dataset.deviceFilter || 'all';
          state.codexDeviceFilter=next;
          try{safeStorageSet('codex-relay-device-filter',next);}catch{}
          if(state.codexProjectFilter && next!=='all' && !projectList(next).some(p=>p.id===state.codexProjectFilter)){
            state.codexProjectFilter='';
            try{safeStorageRemove('codex-relay-project-filter');}catch{}
          }
          if(next!=='all'){
            const dev=device(next);
            if(dev){directConnections.ensure(dev);requestCatalog(next);}
          }
          renderDevices();
          renderSessions();
        };
      }
    }
  }
}

function renderProjects() {
  const projects = projectList();
  syncHtml($('projectList'), projects.length ? projects.map(item => {
    const counts=projectCounts(item.sessions);
    const pending=item.sessions.filter(session=>attentionLabel(sidebarSession(session))).length;
    const collapsed=state.collapsedProjects.has(item.id);
    const sessions=searchSessions(item.sessions),requested=state.sessionListLimits.get(item.id) || 5;
    const limit=requested==='all' ? sessions.length : Math.min(Math.max(requested,sessions.filter(session=>session.pinned).length),sessions.length),remaining=sessions.length-limit;
    const panel='project-chats-'+encodeURIComponent(item.id);
    const more=remaining ? `<button class="more-sessions" data-project-more="${escapeHtml(item.id)}">再显示 ${Math.min(5,remaining)} 条</button><button class="more-sessions" data-project-all="${escapeHtml(item.id)}">显示全部 ${sessions.length} 条</button>` : '';
    const fewer=limit>5 ? `<button class="more-sessions" data-project-recent="${escapeHtml(item.id)}">收起到 5 条</button>` : '';
    const tasks=device(state.selectedDeviceId)?.kind==='local' ? `<a class="more-sessions" href="${escapeHtml(projectAgentHref(item.id))}">执行器任务 ↗</a>` : '';
    return `<section class="project-group" data-node-key="project-group-${escapeHtml(item.id)}"><button class="project project-group-heading" data-project="${escapeHtml(item.id)}" aria-expanded="${!collapsed}" aria-controls="${escapeHtml(panel)}" title="${escapeHtml(item.cwd)}"><div class="project-heading"><span class="project-chevron">${collapsed ? '›' : '⌄'}</span><strong>${escapeHtml(item.name)}</strong>${pending ? `<b class="project-count waiting">${pending} 待处理</b>` : counts.running ? `<b class="project-count running">${counts.running} 运行中</b>` : ''}</div><span>${sessions.length} 条对话${counts.unread ? ` · ${counts.unread} 未读` : ''}</span></button><div class="project-chats${collapsed ? ' hidden' : ''}" id="${escapeHtml(panel)}">${sessions.slice(0,limit).map(session=>sessionRow(session)).join('')}<div class="session-list-actions">${more}${fewer}${tasks}</div></div></section>`;
  }).join('') : '<div class="muted" style="padding:8px">等待同步项目</div>');
  document.querySelectorAll('[data-project]').forEach(button=>button.onclick=()=>{const id=button.dataset.project;if(state.collapsedProjects.has(id))state.collapsedProjects.delete(id);else state.collapsedProjects.add(id);saveProjectLayout();renderSessions();});
  for(const [attribute,kind] of [['projectMore','more'],['projectAll','all'],['projectRecent','recent']])document.querySelectorAll(`[data-${attribute.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase())}]`).forEach(button=>button.onclick=()=>{
    const id=button.dataset[attribute],current=state.sessionListLimits.get(id) || 5;
    state.sessionListLimits.set(id,kind==='all' ? 'all' : kind==='recent' ? 5 : current+5);saveProjectLayout();renderSessions();
  });
}

function saveProjectLayout(){try{safeStorageSet('codex-relay-collapsed-projects',JSON.stringify([...state.collapsedProjects]));safeStorageSet('codex-relay-project-limits',JSON.stringify(Object.fromEntries(state.sessionListLimits)));}catch{}}
function sidebarSession(session){return {...session,pendingAttention:sessionAttention(session,state.views.get(session.id))};}
function sessionRow(session,showProject=false){
  const indicator=sessionIndicator(sidebarSession(session));
  const settings=session.nativeModel ? codexSettingsLabel(session,state.catalogs.get(session.deviceId)) : device(session.deviceId)?.name || session.deviceId;
  const label=session.pinned?'取消置顶':'置顶对话';
  return `<div class="session-row${session.pinned?' is-pinned':''}" data-node-key="session-${escapeHtml(session.id)}"><button class="session ${session.id===state.activeSessionId ? 'active' : ''}" data-session="${escapeHtml(session.id)}"><div class="session-heading"><strong>${escapeHtml(session.title)}</strong><i class="session-indicator ${indicator.kind}" title="${escapeHtml(indicator.label)}" aria-label="${escapeHtml(indicator.label)}"></i></div>${showProject ? `<span class="session-project-label">${escapeHtml(projectName(session))}</span>` : ''}<span>${session.pinned?'置顶 · ':''}${escapeHtml(indicator.label)} · ${escapeHtml(settings)}</span></button><button class="session-pin" type="button"${state.connection!=='connected'||session.cachedPreview?' disabled':''} data-session-pin="${escapeHtml(session.id)}" aria-pressed="${Boolean(session.pinned)}" aria-label="${label}：${escapeHtml(session.title)}" title="${label}"><svg width="16" height="18" viewBox="0 0 20 22" fill="none" aria-hidden="true"><path d="M7 2h7l-1 6 4 4v2H4v-2l4-4-1-6ZM10 14v6" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg></button><span class="session-pin-status" data-pin-status role="status" hidden></span></div>`;
}
async function openSession(id,{attention=false,unread=false}={}){
  const session=state.sessions.find(item=>item.id===id);if(!session)return;
  if(id===state.activeSessionId && !state.draftNewThread && !attention && !unread){
    closeMobileNavigation();
    if(typeof window!=='undefined' && !window.matchMedia?.('(pointer: coarse)')?.matches){
      const input=$('promptInput');
      if(input && typeof input.focus==='function'){
        input.focus();
        const len=String(input.value||'').length;
        try{input.setSelectionRange?.(len,len);}catch{}
      }
    }
    return;
  }
  state.draftNewThread=null;
  codexThreadFind?.close?.();
  if(session.snoozeWokeAt)acknowledgedSnoozeWake.set(id,Number(session.snoozeWokeAt)||0);
  saveDraft();state.unreadVisit=unread ? {id,positioned:false,token:session.completionToken} : null;
  state.restoreSessionId=null;state.activeSessionId=id;state.activeProjectId=sessionProjectId(session);state.selectedDeviceId=session.deviceId;
  historyPreloader.visit(id);
  state.attentionFocus=attention ? id : null;
  const project=projectList().find(item=>item.id===state.activeProjectId),position=searchSessions(project?.sessions || []).findIndex(item=>item.id===id),limit=state.sessionListLimits.get(state.activeProjectId) || 5;
  if(limit!=='all' && position>=limit)state.sessionListLimits.set(state.activeProjectId,Math.ceil((position+1)/5)*5);
  state.collapsedProjects.delete(state.activeProjectId);saveProjectLayout();if(device(session.deviceId)?.executionRelay)directConnections.ensure(device(session.deviceId));requestCatalog(session.deviceId);closeMobileNavigation();render();void loadCodexRelations(session);
  const alreadyFresh=Boolean(session.historyLoaded && session.events?.length && (!session.historyVersion || session.loadedHistoryVersion===session.historyVersion));
  await ensureSessionHistory(session);
  if(!alreadyFresh || state.activeSessionId===id && session.loadedHistoryVersion!==session.historyVersion)render();
  schedulePromptSuggestionFetch(activeSession());
}
function renderPendingNavigation(){
  const scope=typeof activeSidebarDeviceScope==='function'?activeSidebarDeviceScope():state.selectedDeviceId;
  const pending=pendingSessions(state.sessions.map(sidebarSession),scope || undefined),count=pending.length;
  const session=activeSession();
  if(state.unreadVisit && (state.unreadVisit.id!==session?.id || !session?.unread))state.unreadVisit=null;
  const reading=Boolean(session && readingSessions.has(session.id+':'+session.completionToken));
  const busy=state.pendingSwitching || reading && state.unreadVisit?.id===session?.id;
  for(const id of ['nextPendingSidebar','nextPendingBtn'])if($(id)){$(id).disabled=busy || !count;$(id).title=count ? `打开下一个待处理对话，还有 ${count} 条` : '没有待处理对话';}
  if($('attentionCount')){$('attentionCount').textContent=count>99 ? '99+' : String(count);$('attentionCount').hidden=!count;}
  if($('sidebarPendingCount')){$('sidebarPendingCount').textContent=count>99 ? '99+' : String(count);$('sidebarPendingCount').hidden=!count;}
  const menuLabel=count ? `显示左侧栏，还有 ${count} 条待处理` : '显示左侧栏';
  $('showSidebarBtn')?.setAttribute('aria-label',menuLabel);
  if($('showSidebarBtn'))$('showSidebarBtn').title=menuLabel;
  $('attentionBtn')?.setAttribute('aria-label',`筛选待处理对话，共 ${count} 条，包含未读回复和待回答、审批`);
  $('attentionBtn')?.classList.toggle('has-attention',pending.some(session=>attentionLabel(session)));
  $('pendingNavigation')?.classList.toggle('hidden',!state.pendingMode);
  $('exitPendingModeBtn')?.classList.toggle('hidden',!state.pendingMode);
  const status=busy ? '正在打开待处理…' : state.unreadVisit?.error ? '已读保存失败，仍保留未读' : count ? `还有 ${count} 条待处理` : '待处理已看完';
  if($('pendingNavigationStatus') && $('pendingNavigationStatus').textContent!==status)$('pendingNavigationStatus').textContent=status;
}
async function openNextPending(){
  const session=activeSession();
  if(state.pendingSwitching || state.unreadVisit?.id===session?.id && session && readingSessions.has(session.id+':'+session.completionToken))return;
  const target=nextPendingSession(state.sessions.map(sidebarSession),{deviceId:activeSidebarDeviceScope() || undefined,activeSessionId:state.activeSessionId});
  if(!target){renderPendingNavigation();return;}
  state.pendingMode=true;state.pendingSwitching=true;renderPendingNavigation();
  const attention=sessionAttention(target).length>0;
  try{await openSession(target.id,{unread:!attention,attention});}
  finally{state.pendingSwitching=false;renderPendingNavigation();}
}
function positionUnreadVisit(session){
  const visit=state.unreadVisit;
  if(!visit || visit.id!==session?.id || state.activeSessionId!==visit.id || visit.positioned || state.historyLoads.has(visit.id)
    || renderedSessionId!==visit.id || !session.completionToken || !session.events?.length || session.source==='imported' && session.loadedHistoryVersion!==session.historyVersion)return;
  const messages=$('messages'),turn=[...messages.querySelectorAll('[data-turn-id]')].at(-1);
  if(!turn)return;
  const target=turn.querySelector('.turn-result') || turn;
  messages.scrollTop+=target.getBoundingClientRect().top-messages.getBoundingClientRect().top-12;
  // Lazy history hydration can establish or replace the list's completion token.
  // Bind the explicit read intent once the current reply is actually displayed.
  visit.token=session.completionToken;
  visit.positioned=true;
}
function focusAttentionRequest(){
  if(!state.attentionFocus || state.activeSessionId!==state.attentionFocus)return;
  const id=state.attentionFocus,session=activeSession(),view=state.views.get(id),pending=sessionAttention(session,view);
  const target=[...document.querySelectorAll('[data-question-item]')].find(node=>pending.some(item=>item.id===node.dataset.questionItem)) || (view?.approval ? $('approvalSlot') : null);
  if(!target)return;
  state.attentionFocus=null;
  requestAnimationFrame(()=>{if(state.activeSessionId===id){target.scrollIntoView({block:'center',behavior:'smooth'});target.querySelector('button:not(:disabled),input:not(:disabled)')?.focus({preventScroll:true});}});
}

function resetSessionSearch({focus=true}={}) {
  state.sessionQuery='';state.sessionFilter='all';state.sessionResultLimit=5;
  state.codexProjectFilter='';state.codexProjectSearch='';state.codexFeedLimit=30;
state.codexWorkingCollapsed=false;state.codexSnoozedCollapsed=true;state.codexSnoozedLimit=20;state.codexSettledCollapsed=true;state.codexSettledLimit=30;
  try{safeStorageRemove('codex-relay-project-filter');}catch{}
  const input=$('sessionSearch');if(input)input.value='';
  renderSessions();if(focus)input?.focus();
}

function setupSessionSearch() {
  const input=$('sessionSearch');
  input.oninput=()=>{state.sessionQuery=input.value;state.sessionResultLimit=5;renderSessions();};
  input.onkeydown=event=>{if(event.key==='Escape' && !event.isComposing){event.preventDefault();resetSessionSearch();}};
  $('resetSessionSearch').onclick=()=>resetSessionSearch();
  for(const button of document.querySelectorAll('[data-session-filter]'))button.onclick=()=>{
    state.sessionFilter=button.dataset.sessionFilter;state.sessionResultLimit=5;renderSessions();
  };
}

function renderCodexProjectPopover() {
  const list=$('codexProjectPopoverList'),chip=$('codexActiveFilterChip'),dot=$('codexFilterDot');
  if(!list)return;
  const scope=activeSidebarDeviceScope();
  const projects=projectList(scope);
  const q=String(state.codexProjectSearch||'').trim().toLowerCase();
  const matching=q?projects.filter(p=>String(p.name||'').toLowerCase().includes(q)||String(p.cwd||'').toLowerCase().includes(q)):projects;
  if(state.codexProjectFilter && !projects.some(p=>p.id===state.codexProjectFilter)){
    state.codexProjectFilter='';
  }
  const allActive=!state.codexProjectFilter;
  const activeCount=p=>p.sessions.filter(s=>!s.settled||['running','starting','interrupting'].includes(s.status)).length;
  const showDeviceTag=!scope && (typeof activeSidebarDevices==='function'?activeSidebarDevices(state.devices):state.devices).length>1;
  const rows=[
    `<button type="button" class="pfp-row${allActive?' selected':''}" data-codex-filter-project=""><span class="pfp-all-icon" aria-hidden="true">${CODEX_FOLDERS_SVG}</span><span class="pfp-name">所有项目</span><small>${projects.reduce((n,p)=>n+activeCount(p),0)}</small>${allActive?'<i class="pfp-check" aria-hidden="true">✓</i>':''}</button>`,
    ...matching.map(p=>{
      const sel=state.codexProjectFilter===p.id;
      const dev=showDeviceTag?device(p.deviceId):null;
      const devTag=dev?.kind==='remote'?`<span class="t3-device-pill is-compact">${escapeHtml(dev.name)}</span>`:'';
      return `<div class="pfp-row-wrap${sel?' selected':''}"><button type="button" class="pfp-row${sel?' selected':''}" data-codex-filter-project="${escapeHtml(p.id)}">${projectBadgeHtml(p.name)}<span class="pfp-name">${escapeHtml(p.name)}</span>${devTag}<small>${activeCount(p)}</small>${sel?'<i class="pfp-check" aria-hidden="true">✓</i>':''}</button><button type="button" class="pfp-quick-new" data-codex-new-in-project="${escapeHtml(p.id)}" aria-label="在 ${escapeHtml(p.name)} 中新建对话" title="在 ${escapeHtml(p.name)} 中新建对话">${CODEX_SQUARE_PEN_SVG}</button></div>`;
    })
  ];
  if(!matching.length && q)rows.push('<div class="pfp-empty muted">没有匹配的项目</div>');
  syncHtml(list,rows.join(''));
  if(chip){
    const chosen=state.codexProjectFilter?projects.find(p=>p.id===state.codexProjectFilter):null;
    chip.classList.toggle('hidden',!chosen);
    if(chosen)syncHtml(chip,`${projectBadgeHtml(chosen.name)}<span>${escapeHtml(chosen.name)}</span><button type="button" id="clearCodexProjectFilter" aria-label="清除项目筛选" title="清除项目筛选">×</button>`);
    else syncHtml(chip,'');
    if($('clearCodexProjectFilter'))$('clearCodexProjectFilter').onclick=()=>{state.codexProjectFilter='';state.codexFeedLimit=30;try{safeStorageRemove('codex-relay-project-filter');}catch{}renderSessions();};
  }
  if(dot){
    const hasFilter=Boolean(state.codexProjectFilter || state.sessionFilter!=='all');
    dot.classList.toggle('hidden',!hasFilter);
  }
}

function renderCodexCardHtml(session,{working=false,settled=false,workingSince=0}={}){
  const pName=projectName(session);
  const indicator=sessionIndicator(session);
  const hasApproval=!working && !settled && (session.status==='waiting_approval' || (session.pendingAttention||[]).some(a=>a.kind==='approval'));
  const hasQuestion=!working && !settled && !hasApproval && (session.status==='waiting_input' || (session.pendingAttention||[]).some(a=>a.kind==='question'));
  const hasAutoResume=Boolean(!working && !settled && !hasApproval && !hasQuestion && session.limitRecovery?.autoResume && session.limitRecovery?.status==='armed');
  const isFailed=!working && !settled && !hasApproval && !hasQuestion && Boolean(session.unread) && !hasAutoResume && session.status==='failed';
  const isUnreadInterrupted=!working && !settled && !hasApproval && !hasQuestion && !isFailed && Boolean(session.unread) && session.status==='interrupted';
  const isUnreadDone=!working && !settled && !hasApproval && !hasQuestion && !isFailed && !isUnreadInterrupted && indicator.kind==='unread';
  const wokeFresh=Boolean(!working && !settled && !hasApproval && !hasQuestion && session.snoozeWokeAt && acknowledgedSnoozeWake.get(session.id)!==Number(session.snoozeWokeAt));
  const isReadIdle=!working && !settled && !hasApproval && !hasQuestion && !isFailed && !isUnreadInterrupted && !isUnreadDone && !wokeFresh;
  const hasTopStatusPill=Boolean(!working && !settled && (hasApproval || hasQuestion || isFailed || isUnreadInterrupted || isUnreadDone || wokeFresh));
  const dotKind=hasApproval?'waiting is-approval':hasQuestion?'waiting is-input':isFailed?'failed':isUnreadInterrupted?'interrupted':isUnreadDone?'unread':working?'running':'idle';
  const isActive=session.id===state.activeSessionId;
  const when=relativeTimeZh(session.updatedAt||session.createdAt);
  const resolvedWorkingSince=working?(workingSince||resolveWorkingSince(session,{view:state.views.get(session.id),tracker:codexWorkingOrder})):0;
  const elapsed=working?workingElapsedZh(resolvedWorkingSince):'';
  const modelText=session.nativeModel?codexSettingsLabel(session,state.catalogs.get(session.deviceId)):(device(session.deviceId)?.name||'本机');
  const foot=hasTopStatusPill?[when,modelText].filter(Boolean).join(' · '):modelText;
  const settleLabel=settled?'移回活跃':'标记已搞定';
  const isSweep=Boolean(codexSweepPreview?.ids?.has(session.id));
  const section=working?'working':settled?'settled':'active';
  const hasDraft=sessionHasUnsentDraft(session.id);
  sessionDraftBadgeState.set(session.id,hasDraft);
  const draftBadge=hasDraft?`<span class="t3-draft-badge" data-draft-indicator="${escapeHtml(session.id)}" title="有未发送草稿" aria-label="有未发送草稿">${CODEX_DRAFT_PENCIL_SVG}</span>`:'';
  const showSecondaryWoke=wokeFresh && (isFailed || isUnreadInterrupted || isUnreadDone);
  const wokeBadge=showSecondaryWoke?`<span class="t3-woke-badge" title="${session.snoozeWakeReason==='quota_reset'?'额度已重置，已自动唤醒':'延后提醒已到期'}">${session.snoozeWakeReason==='quota_reset'?'额度已重置':'刚唤醒'}</span>`:'';
  const topRight=isSweep
    ? `<span class="t3-sweep-badge" role="status">${codexSweepPreview.action==='settle'?'搞定':'恢复'}</span>`
    : working
      ? `<span class="t3-working-pill"><i class="t3-spinner" aria-hidden="true"></i><span data-working-since="${resolvedWorkingSince}">工作中${elapsed?' '+escapeHtml(elapsed):''}</span></span>`
      : hasApproval
        ? `<span class="t3-status-pill is-approval">${CODEX_STATUS_APPROVAL_SVG}<span>待审批</span></span>`
        : hasQuestion
          ? `<span class="t3-status-pill is-input">${CODEX_STATUS_INPUT_SVG}<span>待回答</span></span>`
          : isFailed
            ? `<span class="t3-status-pill is-failed">${CODEX_STATUS_FAILED_SVG}<span>失败</span></span>`
            : isUnreadInterrupted
              ? `<span class="t3-status-pill is-interrupted">${CODEX_STATUS_FAILED_SVG}<span>已中断</span></span>`
              : isUnreadDone
                ? `<span class="t3-status-pill is-done">${CODEX_STATUS_DONE_SVG}<span>已完成</span></span>`
                : wokeFresh
                  ? `<span class="t3-status-pill is-woke">${CODEX_CLOCK_SVG}<span>${session.snoozeWakeReason==='quota_reset'?'额度已重置':'刚唤醒'}</span></span>`
                  : `<time class="t3-card-time">${escapeHtml(when)}</time>`;
  const disabledAttr=state.connection!=='connected'||session.cachedPreview?' disabled':'';
  const settleBtn=working||isSweep?'':`<button class="t3-settle-pill" type="button"${disabledAttr} data-session-settle="${escapeHtml(session.id)}" data-settle-value="${settled?'false':'true'}" aria-label="${settleLabel}：${escapeHtml(session.title)}" title="${settleLabel}">${CODEX_CHECK_SVG}<span>${settled?'恢复':'搞定'}</span></button>`;
  const moreBtn=isSweep?'':`<button class="t3-card-more-btn" type="button" data-session-menu="${escapeHtml(session.id)}" aria-haspopup="menu" aria-label="更多对话操作：${escapeHtml(session.title)}" title="更多操作">⋯</button>`;
  const pinBadge=session.pinned?`<span class="t3-pin-badge" aria-label="已置顶" title="已置顶">${CODEX_PIN_SVG}</span>`:'';
  const isRenaming=state.inlineRenameSessionId===session.id;
  const titleHtml=isRenaming
    ? `<input class="codex-inline-rename-input" type="text" maxlength="160" value="${escapeHtml(state.inlineRenameValue)}" aria-label="重命名对话" data-inline-rename-input="${escapeHtml(session.id)}">`
    : `<span>${escapeHtml(session.title)}</span>`;
  const stateClasses=[
    isActive?'active':'',
    working?'is-working':'',
    settled?'is-settled':'',
    hasApproval?'is-approval':'',
    hasQuestion?'is-input':'',
    isFailed?'is-failed':'',
    isUnreadInterrupted?'is-interrupted':'',
    isUnreadDone?'is-unread-done':'',
    (wokeFresh && !isUnreadDone && !isFailed && !isUnreadInterrupted)?'is-woke':'',
    isReadIdle?'is-read-idle':''
  ].filter(Boolean).join(' ');
  const showRemoteCardBadge=!(typeof activeSidebarDeviceScope==='function'?activeSidebarDeviceScope():'');
  const devBadge=showRemoteCardBadge && typeof formatRemoteDeviceBadgeHtml==='function'?formatRemoteDeviceBadgeHtml(session,state.devices):'';
  return `<div class="t3-card-wrap${session.pinned?' is-pinned':''}${working?' is-working-wrap':''}${isSweep?' is-sweep-target':''}" data-node-key="flat-${escapeHtml(session.id)}" data-sidebar-section="${section}" data-session-card-id="${escapeHtml(session.id)}"><button class="t3-thread-card ${stateClasses}" type="button" data-session="${escapeHtml(session.id)}"><div class="t3-card-top"><span class="t3-card-proj">${projectBadgeHtml(pName)}<span>${escapeHtml(pName)}</span>${devBadge}</span><span class="t3-card-top-right">${wokeBadge}${draftBadge}${topRight}</span></div><div class="t3-card-title"><i class="t3-dot ${dotKind}" title="${escapeHtml(indicator.label)}"></i>${titleHtml}</div><div class="t3-card-foot"><span class="t3-card-sub">${pinBadge}${escapeHtml(foot)}</span></div></button><div class="t3-card-actions">${settleBtn}${moreBtn}</div></div>`;
}

function renderCodexSnoozedRowHtml(session){
  const pName=projectName(session);
  const disabledAttr=state.connection!=='connected'||session.cachedPreview?' disabled':'';
  const hasDraft=sessionHasUnsentDraft(session.id);
  sessionDraftBadgeState.set(session.id,hasDraft);
  const draftBadge=hasDraft?`<span class="t3-draft-badge" data-draft-indicator="${escapeHtml(session.id)}" title="有未发送草稿" aria-label="有未发送草稿">${CODEX_DRAFT_PENCIL_SVG}</span>`:'';
  const countdown=formatSnoozeCountdownZh(session.snooze);
  const untilAttr=session.snooze?.until!=null?` data-snooze-until="${escapeHtml(session.snooze.until)}"`:'';
  const modeAttr=session.snooze?.mode?` data-snooze-mode="${escapeHtml(session.snooze.mode)}"`:'';
  const trailing=`<span class="t3-snooze-pill"${untilAttr}${modeAttr} title="${escapeHtml(session.snooze?.label||'延后提醒')}">${CODEX_CLOCK_SVG}<span class="t3-snooze-text">${escapeHtml(countdown)}</span></span>`;
  const actions=`<div class="settled-row-actions"><button type="button" class="settled-row-restore"${disabledAttr} data-session-unsnooze="${escapeHtml(session.id)}" aria-label="立即唤醒">唤醒</button><button type="button" class="t3-card-more-btn settled-row-more" data-session-menu="${escapeHtml(session.id)}" aria-haspopup="menu" aria-label="更多操作" title="更多操作">⋯</button></div>`;
  return `<div class="settled-row-wrap snoozed-row-wrap${session.id===state.activeSessionId?' is-active':''}" data-node-key="snoozed-${escapeHtml(session.id)}" data-sidebar-section="snoozed" data-session-card-id="${escapeHtml(session.id)}"><button type="button" class="settled-row-btn" data-session="${escapeHtml(session.id)}" title="${escapeHtml(pName)} · ${escapeHtml(session.title)}"><span class="settled-row-badge">${projectBadgeHtml(pName)}</span><span class="settled-row-title">${escapeHtml(session.title)}</span>${draftBadge}${trailing}</button>${actions}</div>`;
}

function renderCodexSettledRowHtml(session){
  const pName=projectName(session);
  const when=relativeTimeZh(session.updatedAt||session.createdAt);
  const disabledAttr=state.connection!=='connected'||session.cachedPreview?' disabled':'';
  const isSweep=Boolean(codexSweepPreview?.ids?.has(session.id));
  const hasDraft=sessionHasUnsentDraft(session.id);
  sessionDraftBadgeState.set(session.id,hasDraft);
  const draftBadge=hasDraft?`<span class="t3-draft-badge" data-draft-indicator="${escapeHtml(session.id)}" title="有未发送草稿" aria-label="有未发送草稿">${CODEX_DRAFT_PENCIL_SVG}</span>`:'';
  const isRenaming=state.inlineRenameSessionId===session.id;
  const titleHtml=isRenaming
    ? `<input class="codex-inline-rename-input" type="text" maxlength="160" value="${escapeHtml(state.inlineRenameValue)}" aria-label="重命名对话" data-inline-rename-input="${escapeHtml(session.id)}">`
    : `<span class="settled-row-title">${escapeHtml(session.title)}</span>`;
  const trailing=isSweep
    ? `<span class="t3-sweep-badge" role="status">${codexSweepPreview.action==='settle'?'搞定':'恢复'}</span>`
    : `<time class="settled-row-time">${escapeHtml(when)}</time>`;
  const actions=isSweep?'':`<div class="settled-row-actions"><button type="button" class="settled-row-restore"${disabledAttr} data-session-settle="${escapeHtml(session.id)}" data-settle-value="false" aria-label="移回活跃">↩ 恢复</button><button type="button" class="t3-card-more-btn settled-row-more" data-session-menu="${escapeHtml(session.id)}" aria-haspopup="menu" aria-label="更多操作" title="更多操作">⋯</button></div>`;
  return `<div class="settled-row-wrap${session.id===state.activeSessionId?' is-active':''}${isSweep?' is-sweep-target':''}" data-node-key="settled-${escapeHtml(session.id)}" data-sidebar-section="settled" data-session-card-id="${escapeHtml(session.id)}"><button type="button" class="settled-row-btn" data-session="${escapeHtml(session.id)}" title="${escapeHtml(pName)} · ${escapeHtml(session.title)}"><span class="settled-row-badge">${projectBadgeHtml(pName)}</span>${titleHtml}${draftBadge}${trailing}</button>${actions}</div>`;
}

function getVisibleCodexFlatItems(){
  const summaries=state.sessions.filter(s=>!s.parentSessionId).map(sidebarSession);
  const scope=activeSidebarDeviceScope();
  let items=searchSessions(summaries,{query:state.sessionQuery,filter:state.sessionFilter,deviceId:scope || undefined});
  if(state.codexProjectFilter)items=items.filter(s=>sessionProjectId(s)===state.codexProjectFilter);
  return items;
}

function ensureCodexFlatFeedControllers(feed){
  if(codexFlipFeedEl!==feed){
    codexFlipAnimator?.dispose?.();
    codexFlipFeedEl=feed;
    codexFlipAnimator=createSidebarFlipAnimator(feed,{scrollContainer:$('codexSidebarScroll')});
  }
  if(codexSweepFeedEl!==feed){
    codexSweepCtrl?.cancel?.();
    codexSweepFeedEl=feed;
    codexSweepCtrl=createActionSweepController({
      containerEl:feed,
      thresholdPx:6,
      onPreviewChange:preview=>{
        codexSweepPreview=preview;
        renderCodexFlatFeed({animate:false});
      },
      onCommit:({action,ids})=>{
        codexSweepPreview=null;
        void settleCodexSessionsBatch(ids,action==='settle');
      }
    });
  }
  if(codexFlatDelegatedEl!==feed && typeof feed.addEventListener==='function'){
    codexFlatDelegatedEl=feed;
    feed.addEventListener('pointerdown',event=>{
      codexSweepCtrl?.handlePointerDown(event);
    });
    feed.addEventListener('click',event=>{
      if(event.target?.closest?.('[data-inline-rename-input]')){event.stopPropagation();return;}
      const settleBtn=event.target?.closest?.('[data-session-settle]');
      if(settleBtn && feed.contains(settleBtn)){
        event.stopPropagation();
        if(settleBtn.disabled)return;
        const session=state.sessions.find(item=>item.id===settleBtn.dataset.sessionSettle);
        if(session)void settleCodexSession(session,settleBtn.dataset.settleValue==='true');
        return;
      }
      const unsnoozeBtn=event.target?.closest?.('[data-session-unsnooze]');
      if(unsnoozeBtn && feed.contains(unsnoozeBtn)){
        event.stopPropagation();
        if(unsnoozeBtn.disabled)return;
        const session=state.sessions.find(item=>item.id===unsnoozeBtn.dataset.sessionUnsnooze);
        if(session)void snoozeCodexSession(session,{mode:null});
        return;
      }
      const menuBtn=event.target?.closest?.('[data-session-menu]');
      if(menuBtn && feed.contains(menuBtn)){
        event.stopPropagation();
        const session=state.sessions.find(item=>item.id===menuBtn.dataset.sessionMenu);
        if(session)codexThreadMenu?.openMenu(session,{anchorEl:menuBtn,hasDraft:sessionHasUnsentDraft(session.id),snoozeOptions:computeSnoozeOptions({usage:state.usages.get(session.deviceId)})});
        return;
      }
      const toggleBtn=event.target?.closest?.('[data-codex-toggle-section]');
      if(toggleBtn && feed.contains(toggleBtn)){
        const sec=toggleBtn.dataset.codexToggleSection;
        if(sec==='working')state.codexWorkingCollapsed=!state.codexWorkingCollapsed;
        else if(sec==='snoozed')state.codexSnoozedCollapsed=!state.codexSnoozedCollapsed;
        else state.codexSettledCollapsed=!state.codexSettledCollapsed;
        renderCodexFlatFeed({animate:true});
        return;
      }
      const moreActive=event.target?.closest?.('#codexFeedMoreBtn');
      if(moreActive && feed.contains(moreActive)){
        state.codexFeedLimit=(typeof state.codexFeedLimit==='number'?state.codexFeedLimit:10)+20;
        renderCodexFlatFeed({animate:true});
        return;
      }
      const moreSnoozed=event.target?.closest?.('#codexSnoozedMoreBtn');
      if(moreSnoozed && feed.contains(moreSnoozed)){
        state.codexSnoozedLimit+=20;
        renderCodexFlatFeed({animate:true});
        return;
      }
      const moreSettled=event.target?.closest?.('#codexSettledMoreBtn');
      if(moreSettled && feed.contains(moreSettled)){
        state.codexSettledLimit+=30;
        renderCodexFlatFeed({animate:true});
        return;
      }
      const emptyReset=event.target?.closest?.('#flatEmptyReset');
      if(emptyReset && feed.contains(emptyReset)){
        state.codexProjectFilter='';try{safeStorageRemove('codex-relay-project-filter');}catch{}
        resetSessionSearch({focus:false});
        return;
      }
      const openBtn=event.target?.closest?.('[data-session]');
      if(openBtn && feed.contains(openBtn)){
        if(openBtn.dataset.suppressClickUntil && Date.now()<Number(openBtn.dataset.suppressClickUntil)){
          event.preventDefault();event.stopPropagation();return;
        }
        void openSession(openBtn.dataset.session,{attention:state.sessionFilter==='waiting'});
      }
    });
    feed.addEventListener('contextmenu',event=>{
      const cardBtn=event.target?.closest?.('[data-session]');
      if(!cardBtn || !feed.contains(cardBtn))return;
      const session=state.sessions.find(item=>item.id===cardBtn.dataset.session);
      if(!session)return;
      event.preventDefault();
      codexThreadMenu?.openMenu(session,{x:event.clientX,y:event.clientY,hasDraft:sessionHasUnsentDraft(session.id),snoozeOptions:computeSnoozeOptions({usage:state.usages.get(session.deviceId)})});
    });
    feed.addEventListener('dblclick',event=>{
      if(event.target?.closest?.('[data-session-settle],[data-session-menu],[data-inline-rename-input]'))return;
      const cardBtn=event.target?.closest?.('[data-session]');
      if(!cardBtn || !feed.contains(cardBtn))return;
      const session=state.sessions.find(item=>item.id===cardBtn.dataset.session);
      if(session && !session.cachedPreview)startInlineRename(session);
    });
  }
}

function renderCodexFlatFeed({animate=false}={}) {
  const feed=$('codexFlatFeed');
  if(!feed)return;
  ensureCodexFlatFeedControllers(feed);
  renderCodexProjectPopover();
  const items=getVisibleCodexFlatItems();
  if(!items.length){
    codexWorkingOrder.clear();
    lastCodexFlatOrder=[];
    codexFlipAnimator?.suspend?.();
    syncHtml(feed,'<div class="session-empty" role="status"><span>没有匹配的对话</span>'+(state.codexProjectFilter||sessionSearchActive(state.sessionQuery,state.sessionFilter)?'<button class="link-btn" id="flatEmptyReset" type="button">清除筛选</button>':'')+'</div>');
    return;
  }
  const {working,active,snoozed,settled,workingSinceById}=partitionAndSortCodexFeed(items,{views:state.views,workingTracker:codexWorkingOrder});
  const parts=[];
  const nextOrder=[];
  // 1. Always show 工作中 first at top (matching T3)
  if(working.length){
    parts.push(`<button type="button" class="feed-section-head" data-node-key="sec-working" data-sidebar-section="working" data-codex-toggle-section="working" aria-expanded="${!state.codexWorkingCollapsed}"><span>工作中</span><span class="feed-section-meta"><b>${working.length}</b><i class="feed-section-chevron" aria-hidden="true">${CODEX_CHEVRON_DOWN_SVG}</i></span></button>`);
    if(!state.codexWorkingCollapsed)for(const session of working){nextOrder.push(session.id);parts.push(renderCodexCardHtml(session,{working:true,workingSince:workingSinceById.get(session.id)||0}));}
  }
  // 2. Active un-settled cards capped at configured default limit (default 10)
  const limit=state.codexFeedLimit==='all'?active.length:Math.min(Number(state.codexFeedLimit)||10,active.length);
  const visible=active.slice(0,limit);
  if(working.length && visible.length){
    parts.push(`<div class="feed-section-divider" data-node-key="sec-active-divider" data-sidebar-section="active" role="separator" aria-label="已完成与最近对话"><span>已完成 / 最近</span><b>${active.length}</b></div>`);
  }
  for(const session of visible){nextOrder.push(session.id);parts.push(renderCodexCardHtml(session));}
  if(active.length>visible.length)parts.push(`<button class="feed-more-btn" id="codexFeedMoreBtn" data-node-key="codex-feed-more" data-sidebar-section="active" type="button">显示更多（剩 ${active.length-visible.length} 条）</button>`);
  // 2.5. Compact 1-line 已延后 rows
  if(snoozed.length){
    const autoExpandSnoozed=Boolean(state.sessionQuery.trim())&&!active.length&&!working.length;
    const snoozedCollapsed=autoExpandSnoozed?false:state.codexSnoozedCollapsed;
    parts.push(`<button type="button" class="feed-section-head" data-node-key="sec-snoozed" data-sidebar-section="snoozed" data-codex-toggle-section="snoozed" aria-expanded="${!snoozedCollapsed}"><span>已延后</span><span class="feed-section-meta"><b>${snoozed.length}</b><i class="feed-section-chevron" aria-hidden="true">${CODEX_CHEVRON_DOWN_SVG}</i></span></button>`);
    if(!snoozedCollapsed){
      const snoozedVisible=snoozed.slice(0,state.codexSnoozedLimit);
      for(const session of snoozedVisible){nextOrder.push(session.id);parts.push(renderCodexSnoozedRowHtml(session));}
      if(snoozed.length>snoozedVisible.length)parts.push(`<button class="feed-more-btn" id="codexSnoozedMoreBtn" data-node-key="codex-snoozed-more" data-sidebar-section="snoozed" type="button">显示更多已延后（剩 ${snoozed.length-snoozedVisible.length} 条）</button>`);
    }
  }
  // 3. Compact 1-line 已搞定 rows
  if(settled.length){
    const autoExpand=Boolean(state.sessionQuery.trim())&&!active.length&&!working.length;
    const collapsed=autoExpand?false:state.codexSettledCollapsed;
    parts.push(`<button type="button" class="feed-section-head" data-node-key="sec-settled" data-sidebar-section="settled" data-codex-toggle-section="settled" aria-expanded="${!collapsed}"><span>已搞定</span><span class="feed-section-meta"><b>${settled.length}</b><i class="feed-section-chevron" aria-hidden="true">${CODEX_CHEVRON_DOWN_SVG}</i></span></button>`);
    if(!collapsed){
      const settledVisible=settled.slice(0,state.codexSettledLimit);
      for(const session of settledVisible){nextOrder.push(session.id);parts.push(renderCodexSettledRowHtml(session));}
      if(settled.length>settledVisible.length)parts.push(`<button class="feed-more-btn" id="codexSettledMoreBtn" data-node-key="codex-settled-more" data-sidebar-section="settled" type="button">显示更多已搞定（剩 ${settled.length-settledVisible.length} 条）</button>`);
    }
  }
  lastCodexFlatOrder=nextOrder;
  const shouldAnimate=Boolean(animate && !codexSweepPreview && !state.inlineRenameSessionId);
  if(shouldAnimate)codexFlipAnimator?.beforeUpdate();
  syncHtml(feed,parts.join(''));
  if(shouldAnimate)codexFlipAnimator?.afterUpdate({animate:true});
  if(state.inlineRenameSessionId){
    const input=feed.querySelector?.('[data-inline-rename-input]');
    if(input && !input.dataset.renameBound){
      input.dataset.renameBound='1';
      let done=false;
      const finish=commit=>{
        if(done)return;done=true;
        const val=String(input.value||'').trim();
        const targetId=state.inlineRenameSessionId;
        cancelInlineRename({render:false});
        const session=state.sessions.find(s=>s.id===targetId);
        if(commit && session && val && val!==session.title){
          void renameSession(session,val).catch(err=>showComposeNotice(err?.message||'重命名失败',true));
        }else{
          renderCodexFlatFeed({animate:false});
        }
      };
      input.oninput=()=>{state.inlineRenameValue=input.value;};
      input.onkeydown=e=>{
        if(e.key==='Enter'){e.preventDefault();e.stopPropagation();finish(true);}
        else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish(false);}
      };
      input.onblur=()=>finish(true);
      input.onclick=e=>e.stopPropagation();
      input.focus?.();
      input.select?.();
    }
  }
}

function renderSessions({animate=false}={}) {
  const filtering=sessionSearchActive(state.sessionQuery,state.sessionFilter);
  if (!$('codexFlatFeed')) renderProjects();
  renderPendingNavigation();
  const summaries=state.sessions.filter(s=>!s.parentSessionId).map(sidebarSession);
  const sessions=searchSessions(summaries,{query:state.sessionQuery,filter:state.sessionFilter,deviceId:(typeof activeSidebarDeviceScope==='function'?activeSidebarDeviceScope():state.selectedDeviceId) || undefined});
  if($('conversationListTitle'))$('conversationListTitle').textContent=filtering ? state.sessionQuery.trim() ? '搜索结果' : sessionFilterLabels[state.sessionFilter]+'的对话' : '最近对话';
  if($('conversationScope'))$('conversationScope').textContent=(filtering ? '全部项目 · ' : '')+sessions.length+' 条';
  $('resetSessionSearch')?.classList.toggle('hidden',!filtering);
  for(const id of ['projectNav','projectList'])$(id)?.classList.toggle('hidden',filtering);
  $('conversationNav')?.classList.toggle('hidden',!filtering);$('sessionList').classList.toggle('hidden',!filtering);
  for(const button of document.querySelectorAll('[data-session-filter]'))button.setAttribute('aria-pressed',String(button.dataset.sessionFilter===state.sessionFilter));
  if(!filtering){syncHtml($('sessionList'),'');renderCodexFlatFeed({animate});bindSessionRows();return;}
  if (!sessions.length) {
    syncHtml($('sessionList'),filtering ? '<div class="session-empty" role="status"><span>没有匹配的对话</span><button class="link-btn" id="emptySessionSearchReset" type="button">清除搜索与筛选</button></div>' : '<div class="muted" style="padding:8px">这个项目还没有同步对话</div>');
    if($('emptySessionSearchReset'))$('emptySessionSearchReset').onclick=()=>resetSessionSearch();
    renderCodexFlatFeed({animate});bindSessionRows();return;
  }
  const requested = state.sessionResultLimit;
  const limit = requested === 'all' ? sessions.length : Math.min(requested, sessions.length);
  const visible = sessions.slice(0, limit);
  const remaining = sessions.length - visible.length;
  const actions = remaining > 0 ? `<button class="more-sessions" id="moreSessions" type="button">再显示 ${Math.min(5,remaining)} 条</button><button class="more-sessions" id="allSessions" type="button">显示全部 ${sessions.length} 条</button>` : '';
  const collapse = visible.length > 5 ? '<button class="more-sessions" id="recentSessions" type="button">只看最近 5 条</button>' : '';
  const more = actions || collapse ? `<div class="session-list-actions" data-node-key="session-pagination">${actions}${collapse}</div>` : '';
  syncHtml($('sessionList'),visible.map(session=>sessionRow(session,true)).join('')+more);
  renderCodexFlatFeed({animate});
  bindSessionRows();
  const expand = next => {state.sessionResultLimit=next;renderSessions();};
  if ($('moreSessions')) $('moreSessions').onclick = () => expand(Math.min(sessions.length, limit + 5));
  if ($('allSessions')) $('allSessions').onclick = () => expand('all');
  if ($('recentSessions')) $('recentSessions').onclick = () => expand(5);
}
function bindLongPressMenu(btn, getSession){
  let timer=null;
  let startX=0;
  let startY=0;
  const cancel=()=>{if(timer!==null){clearTimeout(timer);timer=null;}};
  btn.onpointerdown=event=>{
    if(!event || (event.pointerType!=='touch' && event.pointerType!=='pen'))return;
    cancel();
    startX=event.clientX||0;
    startY=event.clientY||0;
    timer=setTimeout(()=>{
      timer=null;
      const session=getSession();
      if(!session)return;
      btn.dataset.suppressClickUntil=String(Date.now()+550);
      try{navigator?.vibrate?.(12);}catch{}
      codexThreadMenu?.openMenu(session,{x:startX,y:startY,hasDraft:sessionHasUnsentDraft(session.id),snoozeOptions:computeSnoozeOptions({usage:state.usages.get(session.deviceId)})});
    },450);
  };
  btn.onpointermove=event=>{
    if(timer===null || !event)return;
    if(Math.hypot((event.clientX||0)-startX,(event.clientY||0)-startY)>10)cancel();
  };
  btn.onpointerup=cancel;
  btn.onpointercancel=cancel;
  btn.onpointerleave=cancel;
  btn.dataset.longPressBound='1';
}
function bindSessionRows(){
  const feed=$('codexFlatFeed');
  const outsideFeed=el=>!(feed && typeof feed.contains==='function' && feed.contains(el));
  document.querySelectorAll('[data-session]').forEach(button=>{
    if(outsideFeed(button))button.onclick=()=>openSession(button.dataset.session,{attention:state.sessionFilter==='waiting'});
  });
  document.querySelectorAll('[data-session-settle]').forEach(button=>{
    if(outsideFeed(button))button.onclick=async event=>{
      event.stopPropagation();
      const session=state.sessions.find(item=>item.id===button.dataset.sessionSettle);if(!session)return;
      await settleCodexSession(session,button.dataset.settleValue==='true');
    };
  });
  document.querySelectorAll('[data-session-pin]').forEach(button=>button.onclick=async()=>{
    const session=state.sessions.find(item=>item.id===button.dataset.sessionPin);if(!session)return;
    await toggleCodexPin(session);
  });
  document.querySelectorAll('[data-session-menu]').forEach(button=>{
    if(outsideFeed(button))button.onclick=event=>{
      event.stopPropagation();
      const session=state.sessions.find(item=>item.id===button.dataset.sessionMenu);if(!session)return;
      codexThreadMenu?.openMenu(session,{anchorEl:button,hasDraft:sessionHasUnsentDraft(session.id),snoozeOptions:computeSnoozeOptions({usage:state.usages.get(session.deviceId)})});
    };
  });
  document.querySelectorAll('#codexFlatFeed .t3-thread-card, #codexFlatFeed .settled-row-btn').forEach(btn=>{
    if(btn.dataset.longPressBound==='1')return;
    bindLongPressMenu(btn,()=>state.sessions.find(item=>item.id===btn.dataset.session));
  });
}
function startInlineRename(session){
  if(!session||session.cachedPreview)return;
  state.inlineRenameSessionId=session.id;
  state.inlineRenameValue=session.title||'';
  renderCodexFlatFeed({animate:false});
}
function cancelInlineRename({render:shouldRender=true}={}){
  if(!state.inlineRenameSessionId)return;
  state.inlineRenameSessionId=null;
  state.inlineRenameValue='';
  if(shouldRender)renderCodexFlatFeed({animate:false});
}
const WORKING_STATUS_LIST=['running','starting','waiting_approval','waiting_input','interrupting'];
async function snoozeCodexSession(session,{mode=null,until=null,windowMinutes=null}={}, {recordUndo=true,autoAdvance=true}={}){
  if(!session)return;
  const idx=state.sessions.findIndex(item=>item.id===session.id);
  if(idx<0)return;
  const current=state.sessions[idx];
  const clearing=!mode;
  if(!clearing && WORKING_STATUS_LIST.includes(current.status))return;
  const prevSnooze=current.snooze||null;
  const prevSettled=Boolean(current.settled);
  const prevWokeAt=current.snoozeWokeAt||null;
  const prevActiveId=state.activeSessionId;
  const optimisticSnooze=clearing?null:{
    mode,
    windowMinutes:windowMinutes??null,
    until:until!=null?Number(until):mode==='1h'?Date.now()+3_600_000:mode==='tomorrow'?(()=>{const d=new Date();d.setDate(d.getDate()+1);d.setHours(9,0,0,0);return d.getTime();})():null,
    label:mode==='quota_reset'?'额度重置时':mode==='tomorrow'?'明天 09:00':'1 小时后',
    createdAt:Date.now()
  };
  const nextActiveId=(!clearing && autoAdvance && current.id===state.activeSessionId)
    ? pickNextActiveAfterSettle(getVisibleCodexFlatItems(),new Set([current.id]),{currentActiveId:state.activeSessionId})
    : null;
  const patch=clearing?{snooze:null}:{snooze:optimisticSnooze,settled:false,snoozeWokeAt:null};
  setOptimisticSessionPatch(current.id,patch);
  state.sessions[idx]={...current,...patch};
  renderCodexFlatFeed({animate:true});
  renderPendingNavigation();
  if(nextActiveId)void openSession(nextActiveId);
  if(recordUndo){
    codexUndoManager.push({
      action:clearing?'unsnoozed':'snoozed',
      id:current.id,
      undo:async()=>{
        const target=state.sessions.find(s=>s.id===current.id);
        if(!target)return;
        if(clearing && prevSnooze){
          await snoozeCodexSession(target,{mode:prevSnooze.until?'custom':prevSnooze.mode,until:prevSnooze.until,windowMinutes:prevSnooze.windowMinutes},{recordUndo:false,autoAdvance:false});
        }else{
          await snoozeCodexSession(target,{mode:null},{recordUndo:false,autoAdvance:false});
        }
        if(!clearing && prevActiveId===current.id)void openSession(current.id);
      }
    });
  }
  try{
    const payload=clearing?{clear:true}:{mode,until,windowMinutes};
    const result=await api('/api/sessions/'+encodeURIComponent(current.id)+'/snooze',{method:'PATCH',body:JSON.stringify(payload)});
    clearOptimisticSessionPatch(current.id,clearing?['snooze']:['snooze','settled','snoozeWokeAt']);
    if(result?.session)applyEvent({type:'session',...result.session});
    renderCodexFlatFeed({animate:false});
    renderPendingNavigation();
  }catch(error){
    clearOptimisticSessionPatch(current.id,clearing?['snooze']:['snooze','settled','snoozeWokeAt']);
    const rIdx=state.sessions.findIndex(item=>item.id===current.id);
    if(rIdx>=0)state.sessions[rIdx]={...state.sessions[rIdx],snooze:prevSnooze,settled:prevSettled,snoozeWokeAt:prevWokeAt};
    renderCodexFlatFeed({animate:true});
    renderPendingNavigation();
    showComposeNotice('延后提醒保存失败：'+(error?.message||'请重试'),true);
  }
}

async function settleCodexSession(session,markDone,{recordUndo=true,autoAdvance=true,coSettlingIds=null}={}){
  if(!session)return;
  const idx=state.sessions.findIndex(item=>item.id===session.id);
  if(idx<0)return;
  const current=state.sessions[idx];
  if(markDone && WORKING_STATUS_LIST.includes(current.status))return;
  const prevSettled=Boolean(current.settled);
  const prevUnread=Boolean(current.unread);
  const prevActiveId=state.activeSessionId;
  const excludedIds=coSettlingIds instanceof Set?coSettlingIds:new Set([current.id]);
  const nextActiveId=(markDone && autoAdvance && current.id===state.activeSessionId)
    ? pickNextActiveAfterSettle(getVisibleCodexFlatItems(),excludedIds,{currentActiveId:state.activeSessionId})
    : null;
  const patch={settled:markDone,...(markDone?{unread:false}:{})};
  setOptimisticSessionPatch(current.id,patch);
  state.sessions[idx]={...current,...patch};
  renderCodexFlatFeed({animate:true});
  renderPendingNavigation();
  if(nextActiveId)void openSession(nextActiveId);
  if(recordUndo){
    codexUndoManager.push({
      action:markDone?'settled':'unsettled',
      id:current.id,
      undo:async()=>{
        const target=state.sessions.find(s=>s.id===current.id);
        if(target)await settleCodexSession(target,!markDone,{recordUndo:false,autoAdvance:false});
        if(markDone && prevActiveId===current.id)void openSession(current.id);
      }
    });
  }
  try{
    const result=await api('/api/sessions/'+encodeURIComponent(current.id)+'/settle',{method:'PATCH',body:JSON.stringify({settled:markDone})});
    clearOptimisticSessionPatch(current.id,markDone?['settled','unread']:['settled']);
    if(result?.session)applyEvent({type:'session',...result.session});
    renderCodexFlatFeed({animate:false});
    renderPendingNavigation();
  }catch(error){
    clearOptimisticSessionPatch(current.id,markDone?['settled','unread']:['settled']);
    const rIdx=state.sessions.findIndex(item=>item.id===current.id);
    if(rIdx>=0)state.sessions[rIdx]={...state.sessions[rIdx],settled:prevSettled,unread:prevUnread};
    renderCodexFlatFeed({animate:true});
    renderPendingNavigation();
    showComposeNotice('保存失败：'+(error?.message||'请重试'),true);
  }
}
async function settleCodexSessionsBatch(ids,markDone){
  const targets=(Array.isArray(ids)?ids:[]).map(id=>state.sessions.find(s=>s.id===id)).filter(s=>s && (!markDone || !WORKING_STATUS_LIST.includes(s.status)) && Boolean(s.settled)!==Boolean(markDone));
  if(!targets.length)return;
  const idSet=new Set(targets.map(s=>s.id));
  const prevMap=new Map(targets.map(s=>[s.id,{settled:Boolean(s.settled),unread:Boolean(s.unread)}]));
  const prevActiveId=state.activeSessionId;
  const nextActiveId=(markDone && idSet.has(state.activeSessionId))
    ? pickNextActiveAfterSettle(getVisibleCodexFlatItems(),idSet,{currentActiveId:state.activeSessionId})
    : null;
  for(const s of targets){
    const idx=state.sessions.findIndex(item=>item.id===s.id);
    const patch={settled:markDone,...(markDone?{unread:false}:{})};
    setOptimisticSessionPatch(s.id,patch);
    if(idx>=0)state.sessions[idx]={...state.sessions[idx],...patch};
  }
  renderCodexFlatFeed({animate:true});
  renderPendingNavigation();
  if(nextActiveId)void openSession(nextActiveId);
  for(const s of targets){
    codexUndoManager.push({
      action:markDone?'settled':'unsettled',
      id:s.id,
      undo:async()=>{
        const cur=state.sessions.find(item=>item.id===s.id);
        if(cur)await settleCodexSession(cur,!markDone,{recordUndo:false,autoAdvance:false});
        if(markDone && prevActiveId===s.id)void openSession(s.id);
      }
    });
  }
  await Promise.allSettled(targets.map(async s=>{
    try{
      const result=await api('/api/sessions/'+encodeURIComponent(s.id)+'/settle',{method:'PATCH',body:JSON.stringify({settled:markDone})});
      clearOptimisticSessionPatch(s.id,markDone?['settled','unread']:['settled']);
      if(result?.session)applyEvent({type:'session',...result.session});
    }catch(error){
      clearOptimisticSessionPatch(s.id,markDone?['settled','unread']:['settled']);
      const prev=prevMap.get(s.id);
      const rIdx=state.sessions.findIndex(item=>item.id===s.id);
      if(rIdx>=0 && prev)state.sessions[rIdx]={...state.sessions[rIdx],...prev};
      showComposeNotice('保存失败：'+(error?.message||'请重试'),true);
    }
  }));
  renderCodexFlatFeed({animate:true});
  renderPendingNavigation();
}
async function toggleCodexPin(session,{recordUndo=true}={}){
  if(!session)return;
  const idx=state.sessions.findIndex(item=>item.id===session.id);
  if(idx<0)return;
  const current=state.sessions[idx];
  const prevPinned=Boolean(current.pinned);
  const prevPinOrder=current.pinOrder??null;
  const nextPinned=!prevPinned;
  const nextPinOrder=nextPinned?Math.min(0,...state.sessions.map(s=>Number.isFinite(s.pinOrder)?s.pinOrder:0))-1:null;
  const patch={pinned:nextPinned,pinOrder:nextPinOrder};
  setOptimisticSessionPatch(current.id,patch);
  state.sessions[idx]={...current,...patch};
  renderSessions({animate:true});
  if(prevPinned && recordUndo){
    codexUndoManager.push({
      action:'unpinned',
      id:current.id,
      undo:async()=>{
        const cur=state.sessions.find(item=>item.id===current.id);
        if(cur && !cur.pinned)await toggleCodexPin(cur,{recordUndo:false});
      }
    });
  }
  try{
    const result=await api('/api/sessions/'+encodeURIComponent(current.id)+'/pin',{method:'PATCH',body:JSON.stringify({pinned:nextPinned})});
    clearOptimisticSessionPatch(current.id,['pinned','pinOrder']);
    if(result?.session)applyEvent({type:'session',...result.session});
    renderSessions({animate:false});
  }catch(error){
    clearOptimisticSessionPatch(current.id,['pinned','pinOrder']);
    const rIdx=state.sessions.findIndex(item=>item.id===current.id);
    if(rIdx>=0)state.sessions[rIdx]={...state.sessions[rIdx],pinned:prevPinned,pinOrder:prevPinOrder};
    renderSessions({animate:true});
    showComposeNotice('置顶未保存：'+(error?.message||'请重试'),true);
  }
}
function showComposeNotice(message,isError=false){
  const el=$('composeError');
  if(!el)return;
  el.textContent=message || '';
  el.classList?.toggle?.('is-notice',Boolean(message && !isError));
}
function selectNextVisibleSession(removedId){
  if(state.activeSessionId!==removedId)return;
  const next=state.sessions.find(s=>s.id!==removedId && !s.hidden && !s.archived && !s.parentSessionId);
  if(next)void openSession(next.id);
  else{state.activeSessionId=null;render();}
}
async function toggleSessionUnread(session){
  if(!session)return;
  const idx=state.sessions.findIndex(item=>item.id===session.id);
  if(idx<0)return;
  const current=state.sessions[idx];
  const prevUnread=Boolean(current.unread);
  const nextUnread=!prevUnread;
  setOptimisticSessionPatch(current.id,{unread:nextUnread});
  state.sessions[idx]={...current,unread:nextUnread};
  renderCodexFlatFeed({animate:false});
  renderPendingNavigation();
  try{
    const result=await api('/api/sessions/'+encodeURIComponent(current.id)+'/unread',{method:'POST',body:JSON.stringify({unread:nextUnread})});
    clearOptimisticSessionPatch(current.id,['unread']);
    if(result?.session)applyEvent({type:'session',...result.session});
    renderCodexFlatFeed({animate:false});
    renderPendingNavigation();
  }catch(error){
    clearOptimisticSessionPatch(current.id,['unread']);
    const rIdx=state.sessions.findIndex(item=>item.id===current.id);
    if(rIdx>=0)state.sessions[rIdx]={...state.sessions[rIdx],unread:prevUnread};
    renderCodexFlatFeed({animate:false});
    renderPendingNavigation();
    showComposeNotice('未读状态未保存：'+(error?.message||'请重试'),true);
  }
}
async function renameSession(session,title){
  if(!session)return;
  const idx=state.sessions.findIndex(item=>item.id===session.id);
  const prevTitle=idx>=0?state.sessions[idx].title:session.title;
  if(idx>=0){
    setOptimisticSessionPatch(session.id,{title});
    state.sessions[idx]={...state.sessions[idx],title};
    if(state.activeSessionId===session.id && $('sessionTitle'))$('sessionTitle').textContent=title;
    renderCodexFlatFeed({animate:false});
  }
  try{
    const result=await api('/api/sessions/'+encodeURIComponent(session.id)+'/rename',{method:'POST',body:JSON.stringify({title})});
    clearOptimisticSessionPatch(session.id,['title']);
    if(result?.session)applyEvent({type:'session',...result.session});
    render();
  }catch(error){
    clearOptimisticSessionPatch(session.id,['title']);
    const rIdx=state.sessions.findIndex(item=>item.id===session.id);
    if(rIdx>=0)state.sessions[rIdx]={...state.sessions[rIdx],title:prevTitle};
    if(state.activeSessionId===session.id && $('sessionTitle'))$('sessionTitle').textContent=prevTitle;
    renderCodexFlatFeed({animate:false});
    throw error;
  }
}
async function archiveSession(session){
  if(!session)return;
  const idx=state.sessions.findIndex(s=>s.id===session.id);
  const prevState=idx>=0?{archived:Boolean(state.sessions[idx].archived),hidden:Boolean(state.sessions[idx].hidden)}:null;
  const prevActiveId=state.activeSessionId;
  if(idx>=0){
    setOptimisticSessionPatch(session.id,{archived:true,hidden:true});
    state.sessions[idx]={...state.sessions[idx],archived:true,hidden:true};
    renderCodexFlatFeed({animate:true});
  }
  selectNextVisibleSession(session.id);
  try{
    await api('/api/sessions/'+encodeURIComponent(session.id)+'/archive',{method:'POST',body:JSON.stringify({archived:true})});
    clearOptimisticSessionPatch(session.id,['archived','hidden']);
    render();
  }catch(error){
    clearOptimisticSessionPatch(session.id,['archived','hidden']);
    const rIdx=state.sessions.findIndex(s=>s.id===session.id);
    if(rIdx>=0 && prevState)state.sessions[rIdx]={...state.sessions[rIdx],...prevState};
    if(prevActiveId===session.id)state.activeSessionId=session.id;
    renderCodexFlatFeed({animate:true});
    render();
    showComposeNotice('归档失败：'+(error?.message||'请重试'),true);
  }
}
async function deleteSession(session){
  if(!session)return;
  await api('/api/sessions/'+encodeURIComponent(session.id),{method:'DELETE'});
  state.sessions=state.sessions.filter(s=>s.id!==session.id);
  selectNextVisibleSession(session.id);
  render();
}
async function copySessionLink(session){
  if(!session)return;
  const link=`${location.origin}${location.pathname}?session=${encodeURIComponent(session.id)}`;
  try{
    await writeClipboardText(link);
    showComposeNotice('已复制对话链接');
    setTimeout(()=>{if($('composeError')?.textContent==='已复制对话链接')showComposeNotice('');},2200);
  }catch{
    showComposeNotice('复制对话链接失败，请手动复制地址栏链接',true);
  }
}
async function compactActiveSession(){
  const session=activeSession();
  if(!session){showComposeNotice('请先选择一个对话',true);return;}
  showComposeNotice('正在请求压缩上下文…');
  try{
    await api('/api/sessions/'+encodeURIComponent(session.id)+'/compact',{method:'POST',body:JSON.stringify({})});
    showComposeNotice('已触发上下文压缩');
    setTimeout(()=>{if($('composeError')?.textContent==='已触发上下文压缩')showComposeNotice('');},3000);
  }catch(error){
    showComposeNotice(error.message || '上下文压缩失败',true);
  }
}
function openSideChatWithPrompt(text=''){
  const session=activeSession();
  if(!session){showComposeNotice('请先选择一个对话',true);return;}
  const sideChats=state.sessions.filter(s=>s.parentSessionId===session.id);
  sideChatCtrl?.openSideChat({mode:'codex',parentId:session.id,parentTitle:session.title||'主对话',createNew:true,sideChats});
  const input=$('sideChatInput');
  if(text && input){input.value=text;input.dispatchEvent?.(new Event('input',{bubbles:true}));}
  requestAnimationFrame(()=>input?.focus?.());
}
async function forkLatestResponse(){
  const session=activeSession();
  if(!session){showComposeNotice('请先选择一个对话',true);return;}
  const turns=session.turns || state.views.get(session.id)?.turns || [];
  let latest=null;
  for(let i=turns.length-1;i>=0;i--){
    if(turns[i]?.id && turns[i].status==='completed'){latest=turns[i];break;}
  }
  if(!latest)latest=turns.at(-1);
  if(!latest?.id){showComposeNotice('当前对话还没有可分叉的回复',true);return;}
  await forkFromResponse(session,latest.id,null);
}

function renderTaskNotices(){
  const activeCount=(typeof activeSidebarDevices==='function'?activeSidebarDevices(state.devices):state.devices).length;
  syncHtml($('taskNotices'),[...taskNoticeItems.values()].map(item=>{
    const dev=item.deviceId && typeof device==='function'?device(item.deviceId):null;
    const devPrefix=activeCount>1 && dev?.kind==='remote' && dev.name?`[${dev.name}] `:'';
    return `<div class="task-notice ${['failed','interrupted'].includes(item.kind) ? 'notice-error' : ''}" data-node-key="${escapeHtml(item.key)}"><button class="task-notice-open" data-notice-open="${escapeHtml(item.key)}"><strong>${escapeHtml(({question:'有问题需要你回答',approval:'需要你的审批',done:'本回合已完成',failed:'任务执行失败',interrupted:'任务已中断',snooze_woke:item.reason==='quota_reset'?'额度已重置 · 提醒已唤醒':'延后提醒已到期'})[item.kind])}</strong><span>${escapeHtml(devPrefix)}${escapeHtml(item.projectName || '')}${item.projectName ? ' · ' : ''}${escapeHtml(item.title || '对话')}</span></button><button class="task-notice-close" data-notice-close="${escapeHtml(item.key)}" aria-label="关闭提醒">×</button></div>`;
  }).join(''));
  for(const button of document.querySelectorAll('[data-notice-open]'))button.onclick=()=>{const item=taskNoticeItems.get(button.dataset.noticeOpen);if(item)openSession(item.sessionId,{attention:true});taskNoticeItems.delete(button.dataset.noticeOpen);renderTaskNotices();};
  for(const button of document.querySelectorAll('[data-notice-close]'))button.onclick=()=>{taskNoticeItems.delete(button.dataset.noticeClose);renderTaskNotices();};
}
function observeTaskNotices(baseline=false){
  const summaries=state.sessions.filter(session=>!session.hidden && !session.archived).map(sidebarSession);
  for(const [key,item] of taskNoticeItems){const session=summaries.find(session=>session.id===item.sessionId);if(!session || ['question','approval'].includes(item.kind) && !sessionAttention(session).some(pending=>pending.kind===item.kind && pending.id===item.itemId))taskNoticeItems.delete(key);}
  const notices=taskNoticeTracker.observe(summaries,{baseline});
  for(const item of notices){
    taskNoticeItems.set(item.key,item);
    while(taskNoticeItems.size>4)taskNoticeItems.delete(taskNoticeItems.keys().next().value);
    setTimeout(()=>{taskNoticeItems.delete(item.key);renderTaskNotices();},15000);
    if(document.hidden || !document.hasFocus())sendSystemNotice(item);
  }
  if(notices.length && noticeSound && noticeAudio?.state==='running'){
    if(typeof playNoticeChime==='function'){
      playNoticeChime(notices);
    }else{
      const oscillator=noticeAudio.createOscillator(),gain=noticeAudio.createGain();oscillator.connect(gain);gain.connect(noticeAudio.destination);oscillator.frequency.value=660;gain.gain.setValueAtTime(.05,noticeAudio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,noticeAudio.currentTime+.18);oscillator.start();oscillator.stop(noticeAudio.currentTime+.18);
    }
  }
  renderTaskNotices();
}
async function notificationWorker(){return navigator.serviceWorker?.register('/notification-worker.js',{scope:'/',updateViaCache:'none'});}
function playNoticeChime(notices){
  return noticeChime.play(classifyNoticeChimeKind(notices));
}
async function ensureNoticeAudioReady(){
  const Audio=window.AudioContext || window.webkitAudioContext;
  if(!Audio)return null;
  noticeAudio ||= new Audio();
  if(noticeAudio.state==='suspended')try{await noticeAudio.resume();}catch{}
  return noticeAudio;
}
function syncNoticeSoundToggles(){
  if($('noticeSound'))$('noticeSound').checked=Boolean(noticeSound);
  if($('noticeSoundToggle'))$('noticeSoundToggle').checked=Boolean(noticeSound);
}
async function setNoticeSoundEnabled(enabled,{preview=false}={}){
  noticeSound=Boolean(enabled);
  syncNoticeSoundToggles();
  try{safeStorageSet('codex-relay-notice-sound',String(noticeSound));}catch{}
  if(noticeSound){
    await ensureNoticeAudioReady();
    if(preview)noticeChime.play('completion',{force:true});
  }
}
async function sendSystemNotice(item){
  if(backgroundNotices?.enabled || !noticeSystem || !('Notification' in window) || Notification.permission!=='granted')return;
  try{
    const registration=await notificationWorker();if(!registration)return;
    await navigator.serviceWorker.ready;
    const activeCount=(typeof activeSidebarDevices==='function'?activeSidebarDevices(state.devices):state.devices).length;
    const dev=item.deviceId && typeof device==='function'?device(item.deviceId):null;
    const devPrefix=activeCount>1 && dev?.name?`[${dev.name}] `:'';
    const bodyText=`${item.projectName ? item.projectName + ' · ' : ''}${item.title || '点击查看对话'}`;
    await registration.showNotification(`${devPrefix}Codex Relay · `+({question:'待回答',approval:'待审批',done:'本回合已完成',failed:'执行失败',interrupted:'任务已中断'})[item.kind],{body:bodyText,tag:item.key,data:{sessionId:item.sessionId}});
  }catch{/* Page reminders remain available when the browser cannot notify. */}
}
function setupTaskNotices(){
  $('noticeSettingsBtn').onclick=()=>{const hidden=$('noticeSettings').classList.toggle('hidden');$('noticeSettingsBtn').setAttribute('aria-expanded',String(!hidden));};
  syncNoticeSoundToggles();
  $('noticeSound').onchange=()=>void setNoticeSoundEnabled($('noticeSound').checked,{preview:true});
  const refreshPermission=()=>{$('enableNotifications').textContent=!('Notification' in window) ? '此浏览器不支持系统通知' : Notification.permission==='denied' ? '通知已被浏览器阻止' : noticeSystem && Notification.permission==='granted' ? '关闭页面通知' : '开启页面通知';$('enableNotifications').disabled=!('Notification' in window) || Notification.permission==='denied';$('notificationHint').textContent='页面通知需要网页保持活动；后台提醒请使用下方开关。';};
  refreshPermission();
  $('enableNotifications').onclick=async()=>{if(Notification.permission==='default')await Notification.requestPermission();if(Notification.permission==='granted'){noticeSystem=!noticeSystem;try{safeStorageSet('codex-relay-notice-system',String(noticeSystem));}catch{}if(noticeSystem)try{await notificationWorker();}catch{}}refreshPermission();};
  const unlockOnGesture=()=>{if(noticeSound)void ensureNoticeAudioReady();};
  document.addEventListener('pointerdown',unlockOnGesture,{once:true});
  document.addEventListener('keydown',unlockOnGesture,{once:true});
  const params=new URL(location.href).searchParams;
  const requested=params.get('noticeSession')||params.get('session');
  if(requested){state.restoreSessionId=requested;state.activeSessionId=requested;}
  const jumpMessage=params.get('message');
  if(jumpMessage)state.jumpToMessageId=jumpMessage;
  navigator.serviceWorker?.addEventListener('message',event=>{if(event.data?.type==='open_notice_session')openSession(event.data.sessionId,{attention:true});});
}

async function requestSessionHistory(session, maxTurns = null,options={}) {
  if (!session || session.source !== 'imported') return;
  if (session.historyLoaded && maxTurns == null) return loadSessionHistory(session,options);
  const desired = maxTurns || requestedHistoryLimit(session);
  const currentServerLimit = session.historyLimit || 0;
  const needsMoreFromServer = maxTurns != null && currentServerLimit !== 'all'
    && (desired === 'all' || Number(desired) > Number(currentServerLimit));
  if (session.historyRequested) {
    const inFlight = session.historyRequestedLimit;
    const upgrades = needsMoreFromServer && inFlight !== 'all'
      && (desired === 'all' || (Number(inFlight) || 0) < Number(desired));
    if (!upgrades) return;
  }
  session.historyRequested = true;
  session.historyRequestedLimit = desired;
  try { await api(`/api/sessions/${encodeURIComponent(session.id)}/history`, { method: 'POST', body: JSON.stringify({ maxTurns: desired }) }); }
  catch (error) {
    const current = state.sessions.find(item => item.id === session.id) || session;
    current.historyRequested = false;
    current.historyRequestedLimit = null;
    current.historyFetchError = error.message;
    if (current.id === state.activeSessionId) scheduleRender();
    return;
  }
  // If server already has all requested turns cached, load them immediately.
  if (session.historyLoaded && maxTurns != null && !needsMoreFromServer) {
    await loadSessionHistory(session,options);
    return;
  }
  if (typeof setTimeout === 'function' && needsMoreFromServer) {
    const expectedVer = session.historyVersion;
    setTimeout(() => {
      const current = state.sessions.find(item => item.id === session.id);
      if (current?.historyRequested && current.historyVersion === expectedVer && current.historyRequestedLimit === desired) {
        current.historyRequested = false;
        current.historyRequestedLimit = null;
        void loadSessionHistory(current);
      }
    }, 20000);
  }
}

async function ensureSessionHistory(session,options={}) {
  if (!session) return;
  if(session.source!=='imported')return loadSessionHistory(session,options);
  const limit=requestedHistoryLimit(session),available=session.historyLimit || 5;
  if (session.historyLoaded && (available==='all' || limit!=='all' && available>=limit)) return loadSessionHistory(session,options);
  return requestSessionHistory(session,limit,options);
}

const deferredItemLoads = new Set();
async function loadDeferredItemOutput(sessionId, itemId) {
  if (!sessionId || !itemId) return;
  const loadKey = `${sessionId}:${itemId}`;
  if (deferredItemLoads.has(loadKey)) return;
  deferredItemLoads.add(loadKey);
  try {
    const res = await api(`/api/sessions/${encodeURIComponent(sessionId)}/items/${encodeURIComponent(itemId)}`);
    const view = state.views.get(sessionId);
    const viewItem = view?.timelineById?.get(itemId);
    if (viewItem) {
      if (res.command != null) { viewItem.command = res.command; viewItem.commandDeferred = false; }
      if (res.aggregatedOutput != null) viewItem.aggregatedOutput = res.aggregatedOutput;
      if (res.output != null) viewItem.output = res.output;
      if (res.exitCode != null) viewItem.exitCode = res.exitCode;
      viewItem.outputDeferred = false;
    }
    const session = state.sessions.find(item => item.id === sessionId);
    if (session?.events) {
      for (let i = session.events.length - 1; i >= 0; i--) {
        const it = session.events[i]?.message?.params?.item;
        if (it?.id === itemId) {
          if (res.command != null) { it.command = res.command; it.commandDeferred = false; }
          if (res.aggregatedOutput != null) it.aggregatedOutput = res.aggregatedOutput;
          if (res.output != null) it.output = res.output;
          if (res.exitCode != null) it.exitCode = res.exitCode;
          it.outputDeferred = false;
          break;
        }
      }
    }
    if (sessionId === state.activeSessionId) scheduleRender({ timelineOnly: true });
  } catch { /* user can close and re-open to retry */ }
  finally { deferredItemLoads.delete(loadKey); }
}

const deferredTurnLoads = new Set();
async function loadDeferredTurnEvents(sessionId, turnId) {
  if (!sessionId || !turnId) return;
  const loadKey = `${sessionId}:${turnId}`;
  if (deferredTurnLoads.has(loadKey)) return;
  deferredTurnLoads.add(loadKey);
  try {
    const res = await api(`/api/sessions/${encodeURIComponent(sessionId)}/turns/${encodeURIComponent(turnId)}/events`);
    const session = state.sessions.find(item => item.id === sessionId);
    if (!session || !Array.isArray(session.events) || !Array.isArray(res?.events)) return;
    const stubId = `work-summary:${turnId}`;
    const earlierStubId = `work-summary:${turnId}:earlier`;
    const isStubId = id => id === stubId || id === earlierStubId;
    const stubIndex = session.events.findIndex(ev => isStubId(ev?.message?.params?.item?.id));
    const existingIds = new Set();
    for (const ev of session.events) {
      if (ev?.id) existingIds.add(ev.id);
      const itemId = ev?.message?.params?.item?.id;
      if (itemId && !isStubId(itemId)) existingIds.add(itemId);
    }
    const additions = res.events.filter(ev => {
      const id = ev?.id || ev?.message?.params?.item?.id || null;
      return !id || !existingIds.has(id);
    });
    if (stubIndex >= 0) session.events.splice(stubIndex, 1, ...additions);
    else session.events.push(...additions);
    state.views.delete(sessionId);
    viewFor(session);
    if (sessionId === state.activeSessionId) scheduleRender({ timelineOnly: true });
  } catch { /* user can close and re-open to retry */ }
  finally { deferredTurnLoads.delete(loadKey); }
}

async function loadSessionHistory(session,{background=false}={}) {
  if (!session) return;
  const limit = session.source === 'imported' ? requestedHistoryLimit(session) : 'all';
  if (session.source === 'imported' && session.loadedHistoryVersion!=null && session.historyLoaded && !session.historyFetchError
    && session.loadedHistoryVersion === session.historyVersion && session.loadedHistoryLimit === limit) return;
  if (state.historyLoads.has(session.id)) { state.historyReloads.add(session.id); return; }
  state.historyLoads.add(session.id);
  try {
    const endpoint = `/api/sessions/${encodeURIComponent(session.id)}/history?maxTurns=${limit}&sync=1&detail=summary`;
    const previous = {events:session.events || [], keys:session.loadedHistoryKeys, cursor:session.loadedHistoryLimit === limit ? session.loadedHistoryCursor : null};
    const fetchOpts = { headers: { 'x-codex-history-detail': 'summary' } };
    let result;
    if (typeof window !== 'undefined' && window.__earlyHistory?.id === session.id && limit === 5 && !previous.cursor) {
      const early = window.__earlyHistory.promise;
      window.__earlyHistory = null;
      result = await early;
      if (!result) result = await api(endpoint, fetchOpts);
    } else {
      result = await api(endpoint + (previous.cursor ? `&cursor=${encodeURIComponent(previous.cursor)}` : ''), fetchOpts);
    }
    if (!result.historyLoaded && !result.events?.length) return;
    session = state.sessions.find(item => item.id === session.id) || session;
    let update;
    try {
      if (result.historySync?.kind === 'delta' && session.loadedHistoryCursor !== previous.cursor) throw new Error('历史缓存已改变');
      update = applyHistoryUpdate(previous, result);
    } catch {
      // An evicted cache or expired cursor recovers with one read-only full snapshot.
      result = await api(endpoint, fetchOpts); update = applyHistoryUpdate({}, result);
    }
    const nextSignature = result.historyVersion || JSON.stringify(update.events);
    const changed = (update.cursor ? update.cursor !== session.loadedHistoryCursor : nextSignature !== session.loadedHistoryVersion) || limit !== session.loadedHistoryLimit;
    if (changed) session.events = update.events;
    session.loadedHistoryCursor = update.cursor;
    session.loadedHistoryKeys = update.keys;
    session.loadedHistoryVersion = nextSignature;
    session.loadedHistoryLimit = limit;
    session.turns = result.turns || [];
    session.turnCount = result.turnCount ?? session.turnCount;
    if (Array.isArray(result.editableMessages)) session.editableMessages = result.editableMessages;
    session.historyLoaded = Boolean(result.historyLoaded || result.events?.length);
    if (Number.isFinite(result.messageCount)) session.messageCount = result.messageCount;
    session.historyRequested = false;
    session.historyRequestedLimit = null;
    session.cachedPreview=false;
    const recovered = Boolean(session.historyFetchError);
    session.historyFetchError = null;
    if (!background || session.id === state.activeSessionId) scheduleResumeSave();
    if (changed) { state.views.delete(session.id); viewFor(session); }
    if ((changed || recovered) && session.id === state.activeSessionId) render();
  } catch (error) {
    const current = state.sessions.find(item => item.id === session.id) || session;
    current.historyRequested = false;
    current.historyFetchError = error.message;
    if (current.id === state.activeSessionId) scheduleRender();
  }
  finally {
    state.historyLoads.delete(session.id);
    if (state.historyReloads.delete(session.id)) loadSessionHistory(state.sessions.find(item => item.id === session.id));
    maybeMarkSessionRead();
    historyPreloader.schedule();
  }
}

async function maybeMarkSessionRead() {
  const session=activeSession(), messages=$('messages');
  if(state.restoringPreview || session?.cachedPreview)return;
  positionUnreadVisit(session);
  const visit=state.unreadVisit?.id===session?.id ? state.unreadVisit : null;
  if(visit && (visit.error || visit.token!==session.completionToken))return;
  if (!canMarkSessionRead({session,hidden:document.hidden,focused:document.hasFocus(),
    covered:state.accessRequired || $('app').classList.contains('mobile-nav-open') || Boolean(document.querySelector('.modal:not(.hidden)')),
    loading:state.historyLoads.has(session?.id),atBottom:messages.scrollHeight-messages.scrollTop-messages.clientHeight<96,
    hasContent:Boolean(session?.events?.length) && renderedSessionId===session.id,requestedRead:Boolean(visit?.positioned)})) return;
  const key=session.id+':'+session.completionToken;
  if (readingSessions.has(key)) return;
  readingSessions.add(key);
  renderPendingNavigation();
  try {
    const result=await api(`/api/sessions/${encodeURIComponent(session.id)}/read`,{method:'POST',body:JSON.stringify({completionToken:session.completionToken})});
    applyEvent({type:'session',...result.session});
    if(state.unreadVisit===visit)state.unreadVisit=null;
  } catch {if(state.unreadVisit===visit && visit)visit.error=true;/* Keep the marker until the receipt is confirmed. */}
  finally {readingSessions.delete(key);renderPendingNavigation();}
}

function statusLabel(status) { return ({ starting:'启动中', ready:'待开始', synced:'已同步', running:'执行中', waiting_approval:'等待审批', waiting_input:'等待回答', done:'已完成', failed:'失败', interrupted:'已中断' })[status] || status || '待开始'; }

function processItemLabel(item) {
  const type = item.type || 'system';
  if (processKind(item)==='command') return `${['inProgress','running'].includes(item.status)?'正在运行':'已运行'} ${shortCommand(item.command || item.input || '命令')}`;
  if (type === 'toolCall') {
    const input = String(item.input || '');
    if (/apply_patch/i.test(input)) return '已编辑文件';
    if (/exec_command|Get-Content|Set-Content|apply_patch|git\s+/i.test(input)) return `已运行 ${shortCommand(input)}`;
    if (/browser|cua|playwright|computer/i.test(input)) return '已使用浏览器操作';
    return item.name ? `已调用 ${item.name}` : '已调用工具';
  }
  if (type === 'toolOutput') return '已收到命令输出';
  if (type === 'imageView') return `已查看 ${item.images?.length || 1} 张图像`;
  if (type === 'fileChange') {
    const changes = item.changes || [];
    if (changes.length === 1) {
      const change = changes[0];
      const name = String(change.path || '文件').split(/[\\/]/).at(-1);
      return `已编辑 ${name}${change.additions != null ? ` +${change.additions} -${change.deletions || 0}` : ''}`;
    }
    return `已编辑 ${changes.length || 1} 个文件`;
  }
  if (type === 'plan') return '已更新执行计划';
  if (type === 'contextCompaction' || type === 'context_compaction') return item.status === 'inProgress' ? '正在压缩上下文…' : '上下文已自动压缩';
  if (type === 'mcpToolCall' || type === 'mcp_tool_call') return item.title || `已调用 ${item.server ? `${item.server} · ` : ''}${item.name || '工具'}`;
  if (type === 'webSearch') return item.title || '已使用网络搜索';
  if (type === 'reconnect') return item.text || '正在重新连接';
  if (type === 'computerScreenshot' || type === 'computer') return '已使用浏览器操作';
  if (type === 'reasoning') return '已完成分析';
  return item.text || item.summary || '已记录过程';
}
function shortCommand(value) {
  let text = unwrapShellCommand(value) || extractCommand(value);
  text = String(text).replace(/\s+/g, ' ');
  return text.length > 96 ? `${text.slice(0, 96)}…` : text;
}
function extractCommand(value) {
  let text = String(value || '').trim();
  try {
    const parsed = JSON.parse(text);
    text = parsed.command || parsed.cmd || parsed.input || text;
  } catch { /* keep the original tool input */ }
  if (/tools\.exec_command\s*\(/i.test(text)) {
    const match = text.match(/tools\.exec_command\(\s*\{\s*cmd\s*:\s*"((?:\\.|[^"\\])*)"/is)
      || text.match(/tools\.exec_command\(\s*\{\s*cmd\s*:\s*'((?:\\.|[^'\\])*)'/is);
    if (match) {
      try { text = JSON.parse(`"${match[1]}"`); }
      catch { text = match[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\'); }
    }
  }
  return String(text).trim();
}
function processInput(item) {
  if (item.type === 'commandExecution') return String(item.command || item.input || '').trim();
  return String(item.input || item.command || '').trim();
}
function unwrapShellCommand(raw) {
  let text = extractCommand(raw).trim();
  const wrapper = text.match(/^(?:"(?:[^"]*[\\/])?(?:powershell|pwsh|windows-powershell|cmd|bash|sh|zsh)(?:\.exe)?"|'(?:[^']*[\\/])?(?:powershell|pwsh|windows-powershell|cmd|bash|sh|zsh)(?:\.exe)?'|(?:[^\s"']*[\\/])?(?:powershell|pwsh|windows-powershell|cmd|bash|sh|zsh)(?:\.exe)?)(?:\s+(?:-[A-Za-z0-9-]+(?:\s+(?:Bypass|Hidden|Unrestricted|RemoteSigned|AllSigned|Restricted|Default|Text|Xml|OutputFormat))?|\/[A-Za-z]))*?\s+(?:-Command|-EncodedCommand|-lc|-c|\/c)\s+([\s\S]+)$/i);
  if (wrapper) {
    let inner = wrapper[1].trim();
    if ((inner.startsWith('"') && inner.endsWith('"')) || (inner.startsWith("'") && inner.endsWith("'"))) {
      inner = inner.slice(1, -1).replace(/\\"/g, '"');
    }
    if (inner) text = inner.trim();
  }
  text = text.replace(/^[A-Za-z_][A-Za-z0-9_]*=[^\s]+\s+/, '');
  let prev;
  do {
    prev = text;
    text = text
      .replace(/^\s*\$ErrorActionPreference\s*=\s*(?:'"'[^']*'['"]?|'[^']*'|"[^"]*"|\S+)\s*(?:;|\r?\n|\s+(?=\$|\w+=|@'|@"))/i, '')
      .replace(/^\s*(?:Set-Location|cd)\s+[^;\r\n]+(?:;|\r?\n)\s*/i, '')
      .trim();
  } while (text && text !== prev);
  return text || extractCommand(raw).trim();
}
function liveCommandLabel(raw) {
  const original = extractCommand(raw).trim();
  const unwrapped = unwrapShellCommand(raw).trim();
  const kind = classifyShellCommandKind(raw);
  if (kind === 'search') return '正在搜索';
  if (kind === 'read') return '正在读取文件';
  const combined = `${original}\n${unwrapped}`;
  if (/^(?:python3?|py|pytest)(?:\.exe)?(?:\s|$)/i.test(unwrapped)
    || /(?:^|[\n\r;|&])\s*(?:python3?|py|pytest)(?:\.exe)?\s+(?:-|\S+\.py)/i.test(combined)
    || /@'[\s\S]*(?:from\s+pathlib\s+import|import\s+(?:os|sys|json|re|pathlib|subprocess))/i.test(combined)) {
    return '正在运行 python';
  }
  const KNOWN_TOOLS = [
    ['vitest', 'vitest'], ['pnpm', 'pnpm'], ['yarn', 'yarn'], ['npx', 'npx'], ['npm', 'npm'],
    ['node', 'node'], ['git', 'git'], ['godot', 'godot'], ['cargo', 'cargo'], ['go', 'go'],
    ['dotnet', 'dotnet'], ['ffmpeg', 'ffmpeg'], ['docker', 'docker'], ['curl', 'curl'],
    ['ssh', 'ssh'], ['blender', 'blender'], ['rg', 'rg'], ['cmake', 'cmake'], ['make', 'make'],
    ['esbuild', 'esbuild'], ['vite', 'vite'], ['tsc', 'tsc']
  ];
  const leadToken = (unwrapped.match(/^(?:"([^"]+)"|'([^']+)'|([^\s;|&]+))/) || []).slice(1).find(Boolean) || '';
  const leadBase = leadToken.split(/[\\/]/).pop().replace(/\.(?:exe|cmd|bat|ps1)$/i, '').toLowerCase();
  for (const [key, label] of KNOWN_TOOLS) {
    if (leadBase === key) return `正在运行 ${label}`;
  }
  const cameFromPs = /(?:powershell|pwsh|windows-powershell)(?:\.exe)?/i.test(original);
  const looksLikePsScript = /^\$/.test(original) || /^\$/.test(unwrapped)
    || /\$ErrorActionPreference|Join-Path|Get-Location|@'|@\"/i.test(combined)
    || (cameFromPs && /\r?\n/.test(unwrapped));
  if (looksLikePsScript) return '正在运行 PowerShell';
  if (leadBase && /^[a-z0-9][a-z0-9._-]{0,23}$/i.test(leadBase) && !/\r?\n/.test(unwrapped) && !/[=$@]/.test(leadBase)) {
    return `正在运行 ${leadBase}`;
  }
  return '正在运行命令';
}
function classifyShellCommandKind(raw) {
  const cmd = unwrapShellCommand(raw);
  if (!cmd) return 'command';
  if (/^\s*(?:rg|ripgrep|grep|egrep|fgrep|Select-String|findstr|git\s+grep|find_by_name)\b/i.test(cmd)) return 'search';
  if (/^\s*(?:Get-Content|Get-ChildItem|cat|head|tail|sed\s+-n|ls|dir|type|wc)\b/i.test(cmd)
    && !/(?:^|[\s;|&])(?:Set-Content|Add-Content|Out-File|Remove-Item|Move-Item|Copy-Item|New-Item|apply_patch|node|npm|npx|python|pip|cargo|go|dotnet|rm|mv|cp|mkdir)\b/i.test(cmd)
    && !/(?:^|[^-])>{1,2}\s*\S/.test(cmd)) {
    return 'read';
  }
  return 'command';
}
function processKind(item) {
  const type = item?.type || '';
  if (['contextCompaction', 'context_compaction'].includes(type)) return 'context';
  if (type === 'reconnect') return 'reconnect';
  if (type === 'fileChange') return 'edit';
  if (type === 'imageView') return 'image';
  if (type === 'webSearch') return 'search';
  if (['computerScreenshot', 'computer'].includes(type) || /browser|computer|playwright|cua|chrome/i.test(`${item.server || ''} ${item.name || ''}`)) return 'browser';
  if (type === 'commandExecution') return classifyShellCommandKind(processInput(item));
  const toolName = String(item.name || '').trim().split(/[:/.]/).pop() || '';
  if (['toolCall','mcpToolCall','mcp_tool_call'].includes(type)) {
    if (/^(?:apply_patch|edit_file|write_file|replace_file|multi_replace|create_file|delete_file|patch)$/i.test(toolName)) return 'edit';
    if (/^(?:grep|grep_search|find_by_name|glob|ripgrep|search_web|search)$/i.test(toolName)) return 'search';
    if (/^(?:read_file|view_file|view_file_outline|view_code_item|list_dir|read_resource|list_resources|cat|read)$/i.test(toolName)) return 'read';
    if (/^(?:exec_command|shell_command|shell|run_command|bash|powershell)$/i.test(toolName)) return classifyShellCommandKind(processInput(item));
  }
  if (type === 'toolCall' && /(?:tools\.)?apply_patch\s*\(/i.test(processInput(item))) return 'edit';
  if (type === 'toolCall' && /(?:tools\.)?exec_command\s*\(/i.test(processInput(item))) return classifyShellCommandKind(processInput(item));
  return 'other';
}
function processCategory(item) {
  const kind = processKind(item);
  return ['context', 'image'].includes(kind) ? kind : 'tools';
}
function processCommandCount(items) {return items.filter(item=>['command','read','search'].includes(processKind(item))&&['commandExecution','toolCall','mcpToolCall','mcp_tool_call'].includes(item?.type||'')).filter(item=>processKind(item)==='command').length;}
function turnHistoryLabel(items) {
  const messages=items.filter(item=>['userMessage','agentMessage'].includes(item.type) || item.questions?.length).length,commands=processCommandCount(items);
  return [messages ? `上 ${messages} 条消息` : '',commands ? `${commands} 条命令` : ''].filter(Boolean).join(' · ') || '过程记录';
}
function processGroupLabel(items) {
  const counts = { context: 0, reconnect: 0, image: 0, read: 0, search: 0, command: 0, edit: 0, browser: 0, other: 0 };
  for (const item of items) {
    const kind = processKind(item);
    counts[kind] = (counts[kind] || 0) + 1;
  }
  const activeKinds = Object.entries(counts).filter(([, n]) => n > 0).map(([k]) => k);
  if (activeKinds.length === 1 && activeKinds[0] === 'context') return '上下文已自动压缩';
  if (activeKinds.length === 1 && activeKinds[0] === 'reconnect') return '网络重连记录';
  if (activeKinds.length === 1 && activeKinds[0] === 'image') return `已查看 ${items.reduce((count,item)=>count+(item.images?.length || 1),0)} 张图像`;
  const parts = [];
  if (counts.read > 0) parts.push(`已读取 ${counts.read} 个文件`);
  if (counts.search > 0) parts.push(`已搜索 ${counts.search} 次`);
  if (counts.command > 0) parts.push(`已运行 ${counts.command} 条命令`);
  if (counts.edit > 0) parts.push(`已更改 ${counts.edit} 个文件`);
  if (counts.browser > 0) parts.push(counts.browser > 1 ? `已使用浏览器 ${counts.browser} 次` : '已使用浏览器');
  if (counts.other > 0) parts.push(`已执行 ${counts.other} 项其他操作`);
  if (!parts.length) return items.some(item => /blender/i.test(item.server || '')) ? '已使用 Blender 集成' : '已执行操作';
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} 和 ${parts[1]}`;
  return `${parts.slice(0, -1).join('、')}和${parts[parts.length - 1]}`;
}
function processItemDetails(item) {
  if (item.type === 'imageView') return renderImages(item.images);
  if (item.type === 'commandExecution') {
    const output = item.aggregatedOutput || item.output || '';
    if (item.outputDeferred && !output) {
      if (state.activeSessionId && item.id) void loadDeferredItemOutput(state.activeSessionId, item.id);
      return `<div class="process-detail-label">命令${item.cwd ? ` · ${escapeHtml(item.cwd)}` : ''}</div><pre>${escapeHtml(extractCommand(item.command || item.input || '命令未提供'))}</pre><div class="process-detail-label">输出${item.exitCode != null ? ` · 退出码 ${escapeHtml(item.exitCode)}` : ''}</div><p class="muted">正在加载完整输出…</p>`;
    }
    return `<div class="process-detail-label">命令${item.cwd ? ` · ${escapeHtml(item.cwd)}` : ''}</div><pre>${escapeHtml(extractCommand(item.command || item.input || '命令未提供'))}</pre>${output ? `<div class="process-detail-label">输出${item.exitCode != null ? ` · 退出码 ${escapeHtml(item.exitCode)}` : ''}</div><pre>${escapeHtml(output)}</pre>` : ''}`;
  }
  if (item.type === 'toolCall') return `<div class="process-detail-label">输入</div><pre>${escapeHtml(extractCommand(item.input || '调用参数未提供'))}${item.output ? `\n\n${escapeHtml(item.output)}` : ''}</pre>`;
  if (item.type === 'toolOutput') return `<div class="process-detail-label">输出</div><pre>${escapeHtml(item.output || '命令输出为空')}</pre>`;
  if (item.type === 'fileChange') return (item.changes || []).map(change => `<div class="process-detail-label">${escapeHtml(change.path || '')}</div><pre class="file-diff">${escapeHtml(change.diff || '未提供差异内容')}</pre>`).join('') || '<p>未提供文件明细</p>';
  if (['mcpToolCall', 'webSearch'].includes(item.type)) return `${item.input ? `<div class="process-detail-label">输入 · ${escapeHtml(item.server || '')} ${escapeHtml(item.name || '')}</div><pre>${escapeHtml(item.input)}</pre>` : ''}${item.output ? `<div class="process-detail-label">输出</div><pre>${escapeHtml(item.output)}</pre>` : ''}${item.error ? `<p>${escapeHtml(typeof item.error === 'string' ? item.error : JSON.stringify(item.error))}</p>` : ''}` || '<p>此操作没有文本输出</p>';
  if (item.type === 'reconnect') return `<p>${escapeHtml(item.detail || item.text || '连接中断，正在重试')}</p>`;
  if (item.type === 'plan') return `<div class="markdown">${renderMarkdown(item.text || '')}</div>`;
  if (item.type === 'system') return `<p>${escapeHtml(item.text || '')}</p>`;
  const details = Object.entries(item).filter(([key, value]) => !['id','type','at','text','summary'].includes(key) && value != null).map(([key, value]) => `<div><b>${escapeHtml(key)}</b><span>${escapeHtml(typeof value === 'string' ? value : JSON.stringify(value))}</span></div>`).join('');
  return details ? `<div class="process-kv">${details}</div>` : `<p>${escapeHtml(item.text || item.summary || '已完成')}</p>`;
}
function renderProcessItem(item, index, keyPrefix = 'process') {
  const key = `${keyPrefix}:${item.id || `${item.type || 'item'}:${item.at || index}`}`;
  const category = processKind(item);
  const icon = category === 'command' ? '›_' : category === 'read' ? '▤' : category === 'search' ? '⌕' : category === 'edit' ? '✎' : category === 'browser' ? '◎' : category === 'image' ? '▧' : category === 'reconnect' ? '⌁' : category === 'context' ? '↻' : '·';
  return `<details class="process-item" data-detail-key="${escapeHtml(key)}" data-item-id="${escapeHtml(item.id || '')}"><summary><span class="process-item-icon">${icon}</span><span>${escapeHtml(processItemLabel(item))}</span>${category==='command'?renderCommandClock(item):''}</summary><div class="process-item-detail">${state.openDetailKeys.has(key) ? processItemDetails(item) : ''}</div></details>`;
}
function renderCommandClock(item,current=false){
  const clock=commandTiming(item);
  const label=current&&clock.running?clock.label.replace(/^已运行/,'命令已执行'):clock.label;
  return `<span aria-live="off" class="command-elapsed${clock.longRunning?' is-long-running':''}"${current?' data-command-current="true"':''}${clock.running&&clock.startedAt?` data-command-since="${clock.startedAt}"`:''} title="${clock.running?'这条命令从开始到现在的执行时间；运行较久不一定代表卡死。':'命令执行用时，不包含后续等待。'}">${escapeHtml(label)}</span>`;
}
function renderProcessGroup(items, keyPrefix = 'process') {
  if (items.length === 1 && processKind(items[0]) === 'context') return `<div class="process-notice" data-node-key="${escapeHtml(`${keyPrefix}:notice`)}"><span>↻</span>上下文已自动压缩</div>`;
  if (items.length === 1 && processKind(items[0]) === 'reconnect') return renderProcessItem(items[0], 0, keyPrefix);
  const label = processGroupLabel(items);
  const icon = processKind(items[0]) === 'context' ? '↻' : processKind(items[0]) === 'reconnect' ? '⌁' : processKind(items[0])==='image' ? '▧' : CODEX_HAMMER_SVG;
  const key = `${keyPrefix}:group`;
  const imageGroup=items.every(item=>processKind(item)==='image');
  if(imageGroup)return renderImages(items.flatMap(item=>item.images || []),keyPrefix);
  const body=state.openDetailKeys.has(key) ? renderProcessList(items,keyPrefix) : '';
  return `<details class="process-group${imageGroup ? ' process-image-group' : ''}" data-detail-key="${escapeHtml(key)}"><summary><span class="process-icon">${icon}</span><span>${escapeHtml(label)}</span></summary><div class="process-group-body">${body}</div></details>`;
}
function renderLiveProcessGroup(items,keyPrefix) {
  return renderProcessGroup(items,keyPrefix);
}
function renderProcessList(items,keyPrefix){
  const limit=state.processLimits.get(keyPrefix) || 200,hidden=Math.max(0,items.length-limit);
  const more=hidden ? `<button class="timeline-btn" type="button" data-more-process="${escapeHtml(keyPrefix)}">显示较早的 ${hidden} 项操作</button>` : '';
  return more+items.slice(-limit).map((item,index)=>renderProcessItem(item,index+hidden,keyPrefix)).join('');
}
function renderIntermediateMessage(item, key) {
  return `<div class="process-note t3-interleaved-note markdown" data-node-key="${escapeHtml(key)}">${renderAttachments(item.attachments,item.text || '')}${renderMarkdown(item.text || '')}</div>`;
}
function displayTimelineRows(timeline) {
  const rows = []; let process = []; let category = null;
  const flush = () => { if (process.length) { rows.push({ type:'processGroup', items:process, category }); process = []; category = null; } };
  for (const item of timeline) {
    if (item.type === 'userMessage' || item.type === 'agentMessage' || item.type === 'turnWorkSummary' || item.questions?.length) { flush(); rows.push(item); }
    else {
      const nextCategory = processCategory(item);
      if (process.length && nextCategory !== category) flush();
      category = nextCategory;
      process.push(item);
    }
  }
  flush();
  return rows;
}

function turnResult(turn) {
  const turnItems = Array.isArray(turn?.items) ? turn.items : [];
  const replies = (turn?.segments?.at(-1)?.items || turnItems).filter(item => item.type === 'agentMessage' && !item.questions?.length);
  const result = replies.findLast(item => ['final_answer', 'final'].includes(item.phase))
    || (turn?.status === 'completed' ? replies.findLast(item => !item.phase) : null);
  if (!result) return null;
  if (['inProgress', 'running', 'waiting_input'].includes(turn?.status)
    && (turnItems.slice(turnItems.indexOf(result) + 1).some(item => item.type !== 'reasoning') || (turn?.activity?.at || 0) > (result.at || Infinity))) return null;
  return result;
}

function parsePlanSteps(item) {
  if (!item) return [];
  const rawSteps = Array.isArray(item) ? item : Array.isArray(item.steps) ? item.steps : Array.isArray(item.plan) ? item.plan : null;
  if (rawSteps) {
    return rawSteps
      .map(s => {
        if (typeof s === 'string') return { step: s.trim(), status: 'pending' };
        const text = String(s?.step || s?.text || s?.title || '').trim();
        const rawStatus = String(s?.status || '').toLowerCase();
        const status = ['completed', 'done', 'checked'].includes(rawStatus) ? 'completed'
          : ['inprogress', 'in_progress', 'running', 'active'].includes(rawStatus) ? 'inProgress'
          : 'pending';
        return text ? { step: text, status } : null;
      })
      .filter(Boolean);
  }
  const text = String(item.text || '').replace(/\r\n?/g, '\n');
  const parsed = [];
  for (const line of text.split('\n')) {
    const cb = line.match(/^\s*(?:[-*+]|\d+[.)])\s+\[([ xX/])\]\s+(.+)$/);
    if (cb) {
      const mark = cb[1];
      parsed.push({ step: cb[2].trim(), status: mark === 'x' || mark === 'X' ? 'completed' : mark === '/' ? 'inProgress' : 'pending' });
      continue;
    }
    const num = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (num) parsed.push({ step: num[1].trim(), status: 'pending' });
  }
  return parsed;
}
function renderT3PlanChecklist(itemOrSteps, key, { defaultOpen = true } = {}) {
  const steps = parsePlanSteps(itemOrSteps);
  if (!steps.length) return '';
  const done = steps.filter(s => s.status === 'completed').length;
  const total = steps.length;
  const isOpen = defaultOpen ? !state.closedLiveWorkKeys?.has(key) : state.openDetailKeys.has(key);
  const chevron = typeof CHEVRON_DOWN_SVG === 'string' ? CHEVRON_DOWN_SVG : '⌄';
  const rows = steps.map(step => {
    const cls = step.status === 'completed' ? 'is-completed' : step.status === 'inProgress' ? 'is-active' : 'is-pending';
    const mark = step.status === 'completed' ? '✓' : step.status === 'inProgress' ? '●' : '○';
    return `<li class="t3-task-row ${cls}"><span class="t3-task-mark" aria-hidden="true">${mark}</span><span>${escapeHtml(step.step)}</span></li>`;
  }).join('');
  return `<details class="t3-task-checklist" data-detail-key="${escapeHtml(key)}"${isOpen ? ' open' : ''}><summary><span class="t3-task-icon" aria-hidden="true">${CODEX_LIST_TODO_SVG}</span><span class="t3-task-title">任务 ${done}/${total}</span><span class="t3-task-chevron" aria-hidden="true">${chevron}</span></summary><ul class="t3-task-list">${rows}</ul></details>`;
}
function renderQuestion(item, key, closed = false) {
  const questions=normalizeQuestions(item.questions,item.id,item.delivery);
  const answers=item.questionAnswers || {};
  const answered=questions.every(question=>typeof answers[question.id] === 'string');
  const submitting=item.answerState === 'sending' || questionSubmissions.has(item.id);
  const supported=item.delivery === 'async' || item.delivery === 'rpc';
  const resolved=item.answerState === 'resolved';
  const editable=!answered && !closed && !resolved && supported && !submitting;
  const forwarded=answered && ['forwarded','sent'].includes(item.answerState);
  const label=answered ? (forwarded ? '回答已送到对话' : '已回答') : resolved ? '提问已结束' : submitting ? '正在发送回答…' : closed ? '本回合已结束' : supported ? '请回答' : '请在桌面 Codex 回答';
  if (answered) {
    const rows = questions.map(q => `<div class="t3-q-answered-row"><span>${escapeHtml(q.title)}</span><strong>${escapeHtml(answers[q.id])}</strong></div>`).join('');
    const forwardedNote = item.delivery==='async' && item.answerState==='forwarded'
      ? '<small class="question-note">回答已作为普通消息送到对话；桌面的原生提问卡不会自动提交。</small>'
      : '';
    return `<div class="question-card is-answered" data-node-key="${escapeHtml(key)}" data-question-item="${escapeHtml(item.id)}"><div class="t3-q-answered-head"><span aria-hidden="true">✓</span><span>${label}</span></div>${rows}${forwardedNote}</div>`;
  }
  const drafts=questionDrafts.get(item.id) || {};
  const customTexts=questionCustomTextDrafts.get(item.id) || {};
  const stepState=questionStepState.get(item.id) || { index: 0, collapsed: false };
  const stepIdx=Math.max(0, Math.min(questions.length - 1, Number(stepState.index) || 0));
  const collapsed=Boolean(stepState.collapsed && editable);
  const qAtts=questionAttachmentDrafts.get(item.id) || [];
  const chevron=typeof CHEVRON_DOWN_SVG === 'string' ? CHEVRON_DOWN_SVG : '⌄';
  const renderSingle = (question, qIdx) => {
    const chosen=drafts[question.id] || '';
    const customText=customTexts[question.id] ?? (question.options.some(o=>o.label===chosen) ? '' : chosen);
    const optionsHtml=question.options.length
      ? `<div class="question-options">${question.options.map((option,idx)=>{
        const isSel=chosen === option.label && !customText.trim();
        return `<button type="button" class="question-option${isSel ? ' selected' : ''}" data-question-id="${escapeHtml(question.id)}" data-answer="${escapeHtml(option.label)}" aria-pressed="${isSel}"${editable ? '' : ' disabled'}><span class="q-opt-num">${idx+1}</span><span class="q-opt-body"><span>${escapeHtml(option.label)}</span>${option.description ? `<small>${escapeHtml(option.description)}</small>` : ''}</span></button>`;
      }).join('')}</div>`
      : '';
    const placeholder=question.options.length
      ? '输入你自己的回答，或留空以使用上方所选选项（支持 Ctrl+V 粘贴图片）…'
      : '输入你的回答（支持 Ctrl+V 粘贴图片）…';
    const inputEl=question.isSecret
      ? `<input type="password" autocomplete="off" class="question-free-text" data-question-id="${escapeHtml(question.id)}" aria-label="${escapeHtml(question.title)}：输入回答" placeholder="输入回答…" value="${escapeHtml(customText)}"${editable ? '' : ' disabled'} />`
      : `<textarea rows="2" class="question-free-text" data-question-id="${escapeHtml(question.id)}" aria-label="${escapeHtml(question.title)}：输入回答" placeholder="${placeholder}"${editable ? '' : ' disabled'}>${escapeHtml(customText)}</textarea>`;
    const attTray=qIdx===stepIdx&&qAtts.length
      ? `<div class="q-att-tray">${qAtts.map((a,idx)=>`<div class="q-att-chip"><img src="${escapeHtml(a.dataUrl)}" alt="${escapeHtml(a.name)}" /><span>${escapeHtml(a.name)}</span>${editable?`<button type="button" data-q-rm-att="${idx}" aria-label="移除图片">×</button>`:''}</div>`).join('')}</div>`
      : '';
    return `<fieldset><legend>${escapeHtml(question.title)}</legend>${optionsHtml}<div class="q-free-box">${attTray}${inputEl}</div></fieldset>`;
  };
  const bodyHtml = editable && questions.length > 1
    ? renderSingle(questions[stepIdx], stepIdx)
    : questions.map((q, idx) => renderSingle(q, idx)).join('');
  const note=item.delivery==='async' ? !closed ? '提交后，回答与附图会同步到同一条桌面对话。' : '' : '';
  const hasPrev=editable && questions.length > 1 && stepIdx > 0;
  const hasNext=editable && questions.length > 1 && stepIdx < questions.length - 1;
  const activeHasOpts=Boolean(questions[stepIdx]?.options?.length);
  const footer=editable
    ? `<div class="t3-q-foot"><button type="button" class="q-attach-btn" data-q-add-img="true">📎 添加图片</button><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden data-q-img-input="true" />${activeHasOpts?'<span class="t3-q-foot-hint">按 1–9 快选</span>':''}<div class="t3-q-actions">${hasPrev?'<button type="button" class="t3-q-nav-btn" data-q-prev="true">‹ 上一题</button>':''}${hasNext?'<button type="button" class="t3-q-next-btn" data-q-next="true">下一题 ›</button>':'<button type="button" class="btn primary question-submit t3-q-submit">提交回答</button>'}</div></div>`
    : '';
  const stepMeta=questions.length > 1 && editable ? `<span>${stepIdx + 1}/${questions.length}</span>` : '';
  const headHtml=editable
    ? `<button type="button" class="t3-q-head-btn" data-q-collapse="true" aria-expanded="${!collapsed}"><span class="t3-q-kicker">${label}</span><span class="t3-q-head-meta">${stepMeta}<span class="t3-q-head-chevron" aria-hidden="true">${chevron}</span></span></button>`
    : `<div class="t3-q-head"><span class="t3-q-kicker">${label}</span></div>`;
  return `<div class="question-card t3-question-deck${collapsed?' is-collapsed':''}" data-node-key="${escapeHtml(key)}" data-question-item="${escapeHtml(item.id)}">${headHtml}${collapsed?'':`<div class="t3-q-deck-body">${bodyHtml}${footer}</div>`}${note ? `<small class="question-note t3-q-note-pad">${note}</small>` : ''}${item.questionError ? `<div class="question-error t3-q-note-pad" role="alert">${escapeHtml(item.questionError)}</div>` : ''}</div>`;
}

function bindQuestions(messages) {
  for (const card of messages.querySelectorAll('[data-question-item]')) {
    const itemId=card.dataset.questionItem;
    const save=(id,value)=>{const draft=questionDrafts.get(itemId) || {};draft[id]=value;questionDrafts.set(itemId,draft);};
    const saveCustom=(id,value)=>{const c=questionCustomTextDrafts.get(itemId) || {};c[id]=value;questionCustomTextDrafts.set(itemId,c);};
    const syncStep=(patch)=>{const cur=questionStepState.get(itemId) || { index: 0, collapsed: false };questionStepState.set(itemId, { ...cur, ...patch });scheduleRender();};
    const addFiles=files=>{
      const list=[...(questionAttachmentDrafts.get(itemId)||[])];
      let added=0;
      for(const file of files){
        if(!file||!String(file.type||'').startsWith('image/')||file.size>10*1024*1024||list.length>=4)continue;
        const reader=new FileReader();
        reader.onload=()=>{
          const cur=[...(questionAttachmentDrafts.get(itemId)||[])];
          if(cur.length>=4)return;
          cur.push({name:file.name||'image.png',type:file.type,size:file.size,dataUrl:String(reader.result||'')});
          questionAttachmentDrafts.set(itemId,cur);
          scheduleRender();
        };
        reader.readAsDataURL(file);
        added++;
      }
      return added;
    };
    const collapseBtn=card.querySelector('[data-q-collapse]');
    if(collapseBtn)collapseBtn.onclick=()=>{const cur=questionStepState.get(itemId)||{index:0,collapsed:false};syncStep({collapsed:!cur.collapsed});};
    const prevBtn=card.querySelector('[data-q-prev]');
    if(prevBtn)prevBtn.onclick=()=>{const cur=questionStepState.get(itemId)||{index:0,collapsed:false};syncStep({index:Math.max(0,(cur.index||0)-1)});};
    const nextBtn=card.querySelector('[data-q-next]');
    if(nextBtn)nextBtn.onclick=()=>{const cur=questionStepState.get(itemId)||{index:0,collapsed:false};syncStep({index:(cur.index||0)+1});};
    card.querySelectorAll('.question-option').forEach(button=>button.onclick=()=>{
      const qid=button.dataset.questionId;
      save(qid,button.dataset.answer);
      saveCustom(qid,'');
      for (const sibling of button.parentElement.querySelectorAll('button')) {const selected=sibling === button;sibling.classList.toggle('selected',selected);sibling.setAttribute('aria-pressed',String(selected));}
      const field=button.closest('fieldset').querySelector('.question-free-text');
      if(field)field.value='';
    });
    card.querySelectorAll('.question-free-text').forEach(input=>{
      input.oninput=()=>{
        const qid=input.dataset.questionId;
        saveCustom(qid,input.value);
        if(input.value.trim()){
          save(qid,input.value);
          for (const button of input.closest('fieldset').querySelectorAll('.question-option')) {button.classList.remove('selected');button.setAttribute('aria-pressed','false');}
        } else {
          const prevSel=card.querySelector(`.question-option[data-question-id="${CSS.escape(qid)}"][aria-pressed="true"]`);
          save(qid,prevSel?.dataset.answer || '');
        }
      };
      input.onkeydown=event=>{
        if(event.isComposing)return;
        if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){
          event.preventDefault();
          if(nextBtn)nextBtn.click();
          else card.querySelector('.question-submit')?.click();
        }
      };
      input.onpaste=event=>{
        const files=[...(event.clipboardData?.files||[])].filter(f=>String(f.type||'').startsWith('image/'));
        if(!files.length)return;
        event.preventDefault();
        addFiles(files);
      };
    });
    card.onkeydown=event=>{
      const tag=event.target?.tagName;
      if(tag==='TEXTAREA'||tag==='INPUT'||event.ctrlKey||event.metaKey||event.altKey)return;
      if(/^[1-9]$/.test(event.key)){
        const opts=card.querySelectorAll('.question-option:not(:disabled)');
        const target=opts[Number(event.key)-1];
        if(target){event.preventDefault();target.click();}
      }
    };
    const addBtn=card.querySelector('[data-q-add-img]');
    const fileInput=card.querySelector('[data-q-img-input]');
    if(addBtn&&fileInput){
      addBtn.onclick=()=>fileInput.click();
      fileInput.onchange=()=>{addFiles([...(fileInput.files||[])]);fileInput.value='';};
    }
    card.querySelectorAll('[data-q-rm-att]').forEach(btn=>{
      btn.onclick=()=>{
        const cur=[...(questionAttachmentDrafts.get(itemId)||[])];
        cur.splice(Number(btn.dataset.qRmAtt),1);
        questionAttachmentDrafts.set(itemId,cur);
        scheduleRender();
      };
    });
    const submit=card.querySelector('.question-submit');
    if (submit) submit.onclick=async()=>{
      if (questionSubmissions.has(itemId)) return;
      const view=state.views.get(state.activeSessionId), item=view?.timeline.find(entry=>entry.id === itemId);
      if (!item) return;
      questionSubmissions.add(itemId); item.questionError=null; scheduleRender();
      try {
        const localAtts=questionAttachmentDrafts.get(itemId)||[];
        const uploadIds=[];
        for(const att of localAtts){
          const id=requestId();
          await api('/api/uploads',{method:'POST',body:JSON.stringify({id,name:att.name,dataUrl:att.dataUrl})});
          uploadIds.push(id);
        }
        const answers={...(questionDrafts.get(itemId)||{})};
        await api(`/api/sessions/${encodeURIComponent(view.id)}/questions/${encodeURIComponent(itemId)}/answers`,{method:'POST',body:JSON.stringify({answers,...(uploadIds.length?{attachments:uploadIds}:{})})});
        questionAttachmentDrafts.delete(itemId);
        questionCustomTextDrafts.delete(itemId);
        questionStepState.delete(itemId);
        if (!item.questionAnswers) item.answerState='sending';
      } catch(error) {item.questionError=error.message;}
      finally {questionSubmissions.delete(itemId);scheduleRender();}
    };
  }
}

function turnStartedAt(turn) {
  const items = Array.isArray(turn?.items) ? turn.items : [];
  const userAt = items.find(item => item.type === 'userMessage')?.at;
  const times = items.map(item => item.at).filter(at => Number.isFinite(at) && at > 0);
  return userAt || turn?.startedAt || (times.length ? Math.min(...times) : 0);
}
function turnIsProcessing(turn) {
  return Boolean(turn) && ['inProgress', 'running', 'waiting_input'].includes(turn.status) && !turnResult(turn);
}
function processingTimeLabel(startedAt, now = Date.now()) {
  return startedAt ? `已处理 ${elapsedTime(startedAt, now)}` : '';
}
function elapsedTime(startedAt, endedAt) {
  const seconds = Math.max(0, Math.floor((endedAt - startedAt) / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
  return `${Math.floor(seconds / 3600)} 小时 ${Math.floor(seconds % 3600 / 60)} 分 ${seconds % 60} 秒`;
}
function turnDuration(turn, now = Date.now()) {
  if(turn.segments) {
    if(!turn.segments.some(segment=>turnStartedAt(segment)))return '';
    const elapsed=combinedTurnElapsed(turn,now);
    return `${turnIsProcessing(turn) ? '已处理' : '用时'} ${elapsedTime(0,elapsed)}`;
  }
  const startedAt = turnStartedAt(turn);
  if (!startedAt) return '';
  if (turnIsProcessing(turn)) return processingTimeLabel(startedAt, now);
  const final = turnResult(turn);
  const endedAt = Math.max(turn.completedAt || 0, final?.at || 0) || Math.max(startedAt, ...turn.items.map(item => item.at).filter(Number.isFinite));
  return `用时 ${elapsedTime(startedAt, endedAt)}`;
}
function combinedTurnElapsed(turn,now) {
  return turn.segments.reduce((total,segment,index)=>{
    const start=turnStartedAt(segment);if(!start)return total;
    const processing=index===turn.segments.length-1 && turnIsProcessing(turn);
    const end=processing ? now : Math.max(segment.completedAt || 0,turnResult(segment)?.at || 0)
      || Math.max(start,...segment.items.map(item=>item.at).filter(Number.isFinite));
    return total+Math.max(0,end-start);
  },0);
}
function turnProcessingSince(turn,now=Date.now()) {
  return turn.segments ? now-combinedTurnElapsed(turn,now) : turnStartedAt(turn);
}
function liveActivityLabel(activity) {
  if (!activity) return '思考中…';
  const item = { ...activity, type:activity.type || activity.kind };
  const running = ['inProgress','running'].includes(activity.status);
  const kind = processKind(item);
  if (kind === 'reconnect') return item.text || '正在重新连接';
  if (kind === 'command') return running ? liveCommandLabel(item.command || item.input) : '思考中…';
  if (kind === 'edit') {
    const files = (item.changes || []).map(change => String(change.path || '').split(/[\\/]/).at(-1)).filter(Boolean);
    return `${running ? '正在编辑' : '思考中…'}${running && files.length ? ' ' + files.join('、') : ''}`;
  }
  if (kind === 'browser') return `${running ? '正在使用浏览器' : '思考中…'}${running && item.title ? '：' + item.title : ''}`;
  if (kind === 'context') return running ? '正在压缩上下文…' : '上下文已自动压缩';
  return running ? `正在调用 ${item.title || item.name || item.server || '工具'}` : '思考中…';
}

function codexWorkElapsedMs(turn, now = Date.now()) {
  if (turn.segments) {
    if (!turn.segments.some(segment => turnStartedAt(segment))) return 0;
    return combinedTurnElapsed(turn, now);
  }
  const startedAt = turnStartedAt(turn);
  if (!startedAt) return 0;
  if (turnIsProcessing(turn)) return Math.max(0, now - startedAt);
  const final = turnResult(turn);
  const endedAt = Math.max(turn.completedAt || 0, final?.at || 0) || Math.max(startedAt, ...turn.items.map(item => item.at).filter(Number.isFinite));
  return Math.max(0, endedAt - startedAt);
}
function codexWorkHeaderLabel(turn, now = Date.now()) {
  const ms = codexWorkElapsedMs(turn, now);
  const durationText = typeof formatWorkedDurationZh === 'function' ? formatWorkedDurationZh(ms) : (ms >= 1000 ? elapsedTime(0, ms) : '');
  if (turnIsProcessing(turn)) return durationText ? `工作中 · ${durationText}` : '工作中…';
  if (turn.status === 'interrupted' || turn.status === 'failed') return durationText ? `已停止，用时 ${durationText}` : '已停止';
  return durationText ? `工作了 ${durationText}` : '工作过程';
}
function refreshProcessingTimes(now = Date.now()) {
  for (const node of document.querySelectorAll('[data-processing-since]')) {
    const since = Number(node.dataset.processingSince);
    let label;
    if (node.dataset.processingKind === 't3-work') {
      const durationText = typeof formatWorkedDurationZh === 'function' ? formatWorkedDurationZh(Math.max(0, now - since)) : elapsedTime(since, now);
      label = durationText ? `工作中 · ${durationText}` : '工作中…';
    } else {
      const raw = processingTimeLabel(since, now);
      label = node.dataset.processingKind === 'live' ? raw.replace(/^已处理/, '本轮已执行') : raw;
    }
    if (node.textContent !== label) node.textContent = label;
  }
  for(const node of document.querySelectorAll('[data-command-since]')){
    const timing=commandTiming({status:'inProgress',startedAt:Number(node.dataset.commandSince)},now);
    const label=node.dataset.commandCurrent==='true'?timing.label.replace(/^已运行/,'命令已执行'):timing.label;
    if(node.textContent!==label)node.textContent=label;
    if(node.classList.contains('is-long-running')!==timing.longRunning)node.classList.toggle('is-long-running',timing.longRunning);
  }
  for(const node of document.querySelectorAll('[data-working-since]')){
    const since=Number(node.dataset.workingSince);
    const elapsed=workingElapsedZh(since,now);
    const label=elapsed?`工作中 ${elapsed}`:'工作中';
    if(node.textContent!==label)node.textContent=label;
  }
}

function currentCommand(turn){
  // Parallel calls can finish out of order. A newer completed operation must
  // not hide another command that is still executing in the current segment.
  const segment=turn.segments?.at(-1)||turn,commands=new Map();
  for(const item of segment.items)if(processKind(item)==='command')commands.set(item.id,item);
  const activity=segment.activity;
  if(activity&&processKind({...activity,type:activity.type||activity.kind})==='command'){
    const item=commands.get(activity.id),merged={...activity,...item,startedAt:item?.startedAt||activity.startedAt};
    if(item?.status==='completed'||activity.status==='completed')merged.status='completed';
    commands.set(activity.id,merged);
  }
  return [...commands.values()].filter(item=>['inProgress','running'].includes(item.status))
    .sort((a,b)=>(b.startedAt||b.at||0)-(a.startedAt||a.at||0))[0]||null;
}

function renderCurrentTurnClock(turn,now=Date.now()){
  if(!turnStartedAt(turn))return '<span class="command-elapsed">本轮起始时间未知</span>';
  const since=turnProcessingSince(turn,now),label=processingTimeLabel(since,now).replace(/^已处理/,'本轮已执行');
  return `<span class="command-elapsed" aria-live="off" data-processing-kind="live" data-processing-since="${since}" title="本轮请求已进行的总时间；当前没有命令正在执行。">${escapeHtml(label)}</span>`;
}

function renderExecutionAlert(alert,key,label='执行遇到问题'){
  const capacity=/selected model is at capacity/i.test(alert.message || '');
  const session=typeof activeSession==='function'?activeSession():null;
  const offline=typeof device==='function'?!device(session?.deviceId || state.selectedDeviceId)?.online:true;
  const busy=['running','starting','waiting_approval','waiting_input','interrupting'].includes(session?.status);
  const showContinue=!alert.retrying && session?.threadId && !offline && !busy && !state.restoringPreview && !session?.cachedPreview;
  const continueBtn=showContinue?'<div class="turn-alert-actions"><button type="button" class="turn-continue-btn" data-continue-turn="true">继续</button></div>':'';
  return `<div class="turn-alert" role="alert" data-node-key="${escapeHtml(key)}"><strong>${alert.retrying ? '正在重试' : capacity ? '模型暂时繁忙' : label}</strong><span>${escapeHtml(alert.message)}</span>${capacity ? '<small>这次请求未完成。</small>' : ''}${continueBtn}</div>`;
}
function renderViewError(view,turns){
  const error=String(view.error || '').trim();
  const turnError=String(turns.at(-1)?.alert?.message || '').trim();
  if(view.retrying)return '';
  if(turnError && (!error || error===turnError))return '';
  if(!error && view.status==='failed') return renderExecutionAlert({message:'本回合执行失败，暂未取得具体原因。可以展开历史查看最后收到的消息和命令。'},'view-error','执行失败');
  if(!error && view.status==='interrupted') return renderExecutionAlert({message:'本回合已中断，未收到完整回复。可以展开历史查看已完成的过程；编辑上一条提示词后可以继续发送。'},'view-error','已中断');
  if(!error)return '';
  return renderExecutionAlert({message:error},'view-error','Codex 错误');
}
function findActivePendingQuestion(session, view) {
  if(!session||!view||session.cachedPreview)return null;
  const turns=conversationTurns(timelineTurns(view.timeline||[]));
  const last=turns.at(-1);
  if(!last||!['inProgress','running','waiting_input'].includes(last.status))return null;
  const items=(last.segments?.at(-1)?.items||last.items||[]);
  for(let i=items.length-1;i>=0;i--){
    const item=items[i];
    if(!item?.questions?.length)continue;
    const questions=normalizeQuestions(item.questions,item.id,item.delivery);
    const answers=item.questionAnswers||{};
    const answered=questions.every(q=>typeof answers[q.id]==='string');
    const resolved=item.answerState==='resolved';
    const supported=item.delivery==='async'||item.delivery==='rpc';
    if(!answered&&!resolved&&supported)return {item,questions};
  }
  return null;
}
function dockedQuestionHasAnswer(activeQ, stepIdx) {
  if(!activeQ)return false;
  const q=activeQ.questions[stepIdx];
  if(!q)return false;
  const drafts=questionDrafts.get(activeQ.item.id)||{};
  const custom=(questionCustomTextDrafts.get(activeQ.item.id)||{})[q.id]||'';
  return Boolean(custom.trim()||String(drafts[q.id]||'').trim());
}
function syncDockedQuestionSubmitState() {
  const submitBtn=$('composerQuestionSubmitBtn');
  if(!submitBtn||!activeDockedQuestion)return;
  const item=activeDockedQuestion.item,questions=activeDockedQuestion.questions;
  const stepState=questionStepState.get(item.id)||{index:0,collapsed:false};
  const stepIdx=Math.max(0,Math.min(questions.length-1,Number(stepState.index)||0));
  const submitting=item.answerState==='sending'||questionSubmissions.has(item.id);
  const isLast=stepIdx>=questions.length-1;
  submitBtn.textContent=submitting?'发送中…':isLast?'提交回答':'下一题';
  submitBtn.disabled=submitting||(isLast?!questions.every((_,i)=>dockedQuestionHasAnswer(activeDockedQuestion,i)):!dockedQuestionHasAnswer(activeDockedQuestion,stepIdx));
}
function updateDockedQuestionKeyHints() {
  const tray=$('composerQuestionTray');
  if(!tray||tray.classList.contains('hidden'))return;
  for(const badge of tray.querySelectorAll('.cqt-opt-key')){
    const n=badge.dataset.optIndex;
    badge.textContent=promptInputFocused?`Alt+${n}`:n;
  }
}
function renderComposerQuestionTray(session, activeQ) {
  const composer=$('composer'),tray=$('composerQuestionTray'),prevBtn=$('composerQuestionPrevBtn'),submitBtn=$('composerQuestionSubmitBtn'),input=$('promptInput');
  if(!composer||!tray)return;
  if(!activeQ){
    composer.classList?.remove('has-docked-question');
    tray.classList?.add('hidden');
    if(typeof syncHtml==='function')syncHtml(tray,'');
    prevBtn?.classList?.add('hidden');
    submitBtn?.classList?.add('hidden');
    return;
  }
  const {item,questions}=activeQ;
  const drafts=questionDrafts.get(item.id)||{};
  const customMap=questionCustomTextDrafts.get(item.id)||{};
  const stepState=questionStepState.get(item.id)||{index:0,collapsed:false};
  const stepIdx=Math.max(0,Math.min(questions.length-1,Number(stepState.index)||0));
  const collapsed=Boolean(stepState.collapsed);
  const q=questions[stepIdx];
  const submitting=item.answerState==='sending'||questionSubmissions.has(item.id);
  const customVal=customMap[q.id]??'';
  const hasCustom=Boolean(customVal.trim());
  const chosen=drafts[q.id]||'';
  const chevron=typeof CHEVRON_DOWN_SVG==='string'?CHEVRON_DOWN_SVG:'⌄';
  const stepMeta=questions.length>1?`<span class="cqt-step">${stepIdx+1}/${questions.length}</span>`:'';
  const optionsHtml=q.options.length
    ? `<div class="cqt-options" role="group" aria-label="${escapeHtml(q.title)}">${q.options.map((opt,idx)=>{
      const isSel=chosen===opt.label&&!hasCustom;
      const keyLabel=promptInputFocused?`Alt+${idx+1}`:String(idx+1);
      return `<button type="button" class="cqt-option${isSel?' is-selected':''}${hasCustom?' is-dimmed':''}" data-cqt-opt="${idx}" data-cqt-answer="${escapeHtml(opt.label)}" aria-pressed="${isSel}"${submitting?' disabled':''}><span class="cqt-opt-key" data-opt-index="${idx+1}">${keyLabel}</span><span class="cqt-opt-body"><span class="cqt-opt-label">${escapeHtml(opt.label)}</span>${opt.description?`<small class="cqt-opt-desc">${escapeHtml(opt.description)}</small>`:''}</span></button>`;
    }).join('')}</div>`
    : '';
  const bodyHtml=collapsed?'':`<div class="cqt-body"><div class="cqt-question">${escapeHtml(q.title)}</div>${optionsHtml}${item.questionError?`<div class="question-error" role="alert">${escapeHtml(item.questionError)}</div>`:''}</div>`;
  syncHtml(tray,`<button type="button" class="cqt-head" data-cqt-collapse="true" aria-expanded="${!collapsed}"><span class="cqt-head-left"><span class="cqt-header">${escapeHtml(q.header||'请回答')}</span>${collapsed?`<span class="cqt-head-preview">${escapeHtml(q.title)}</span>`:''}</span><span class="cqt-head-right">${stepMeta}<span class="cqt-chevron${collapsed?' is-collapsed':''}" aria-hidden="true">${chevron}</span></span></button>${bodyHtml}`);
  tray.classList.remove('hidden');
  composer.classList.add('has-docked-question');
  if(input){
    input.placeholder=q.options.length
      ?'输入你自己的回答，或留空以使用上方所选选项（支持 Ctrl+V 粘贴图片）'
      :'输入你的回答（支持 Ctrl+V 粘贴图片）';
    if(input.value!==customVal && document.activeElement!==input){
      input.value=customVal;
      autoResizePrompt();
    }
  }
  if(prevBtn)prevBtn.classList.toggle('hidden',!(questions.length>1&&stepIdx>0));
  if(submitBtn)submitBtn.classList.remove('hidden');
  syncDockedQuestionSubmitState();
}
function selectDockedQuestionOption(idx) {
  if(!activeDockedQuestion)return false;
  const {item,questions}=activeDockedQuestion;
  const stepState=questionStepState.get(item.id)||{index:0,collapsed:false};
  if(stepState.collapsed)return false;
  const stepIdx=Math.max(0,Math.min(questions.length-1,Number(stepState.index)||0));
  const q=questions[stepIdx];
  const opt=q?.options?.[idx];
  if(!opt)return false;
  const d=questionDrafts.get(item.id)||{};d[q.id]=opt.label;questionDrafts.set(item.id,d);
  const c=questionCustomTextDrafts.get(item.id)||{};c[q.id]='';questionCustomTextDrafts.set(item.id,c);
  const input=$('promptInput');
  if(input&&input.value){input.value='';autoResizePrompt();saveDraft();}
  renderComposerQuestionTray(activeSession(),activeDockedQuestion);
  return true;
}
function stepDockedQuestion(delta) {
  if(!activeDockedQuestion)return;
  const {item,questions}=activeDockedQuestion;
  const cur=questionStepState.get(item.id)||{index:0,collapsed:false};
  const prevIdx=Math.max(0,Math.min(questions.length-1,Number(cur.index)||0));
  const nextIdx=Math.max(0,Math.min(questions.length-1,prevIdx+delta));
  const input=$('promptInput');
  if(input){
    const c=questionCustomTextDrafts.get(item.id)||{};
    c[questions[prevIdx].id]=input.value;
    questionCustomTextDrafts.set(item.id,c);
    input.value=c[questions[nextIdx].id]||'';
    autoResizePrompt();
  }
  questionStepState.set(item.id,{...cur,index:nextIdx});
  renderComposerQuestionTray(activeSession(),activeDockedQuestion);
}
async function advanceOrSubmitDockedQuestion() {
  const session=activeSession(),activeQ=activeDockedQuestion;
  if(!session||!activeQ)return;
  const {item,questions}=activeQ;
  if(questionSubmissions.has(item.id))return;
  const cur=questionStepState.get(item.id)||{index:0,collapsed:false};
  const stepIdx=Math.max(0,Math.min(questions.length-1,Number(cur.index)||0));
  const input=$('promptInput');
  if(input){
    const c=questionCustomTextDrafts.get(item.id)||{};
    c[questions[stepIdx].id]=input.value;
    questionCustomTextDrafts.set(item.id,c);
  }
  if(stepIdx<questions.length-1){stepDockedQuestion(1);return;}
  const answers={};
  const d=questionDrafts.get(item.id)||{};
  const c=questionCustomTextDrafts.get(item.id)||{};
  for(const q of questions){
    const custom=String(c[q.id]||'').trim();
    const sel=String(d[q.id]||'').trim();
    if(custom||sel)answers[q.id]=custom||sel;
  }
  if(Object.keys(answers).length<questions.length){syncDockedQuestionSubmitState();return;}
  questionSubmissions.add(item.id);
  item.questionError=null;
  renderComposerQuestionTray(session,activeQ);
  try{
    const uploadIds=state.attachments.map(a=>a.id).filter(Boolean);
    const queued=imageUploads.list(session.id);
    for(const task of queued){
      if(task.dataUrl){
        const uid=requestId();
        await api('/api/uploads',{method:'POST',body:JSON.stringify({id:uid,name:task.name,dataUrl:task.dataUrl})});
        uploadIds.push(uid);
        imageUploads.remove(task.id);
      }
    }
    await api(`/api/sessions/${encodeURIComponent(session.id)}/questions/${encodeURIComponent(item.id)}/answers`,{method:'POST',body:JSON.stringify({answers,...(uploadIds.length?{attachments:uploadIds}:{})})});
    questionAttachmentDrafts.delete(item.id);
    questionCustomTextDrafts.delete(item.id);
    questionStepState.delete(item.id);
    questionDrafts.delete(item.id);
    if(input){input.value='';autoResizePrompt();}
    state.attachments=[];
    saveDraft();
    if(!item.questionAnswers)item.answerState='sending';
    activeDockedQuestion=null;
    renderComposerQuestionTray(session,null);
    scheduleRender();
  }catch(error){
    item.questionError=error.message;
    renderComposerQuestionTray(session,activeQ);
  }finally{
    questionSubmissions.delete(item.id);
    if(activeDockedQuestion?.item.id===item.id)renderComposerQuestionTray(session,activeDockedQuestion);
  }
}

function liveActionPreviewText(activity, activeItems = [], { running = false, editRunning = false } = {}) {
  const clip = (s, max) => {
    const clean = String(s || '').replace(/\s+/g, ' ').trim();
    return clean.length > max ? clean.slice(0, max - 1).trimEnd() + '…' : clean;
  };
  if (running && activity) {
    const raw = typeof unwrapShellCommand === 'function' ? unwrapShellCommand(activity.command || activity.input) : String(activity.command || activity.input || '');
    const cleanedLines = String(raw || '')
      .split(/\r?\n/)
      .map(line => line.trim())
      .map(line => line.replace(/^\$ErrorActionPreference\s*=\s*(?:'[^']*'(?:"[^"]*"'[^']*')*|"[^"]*"|\S+)\s*(?:;|\s*)/i, '').trim())
      .map(line => line.replace(/^(?:'\s*"|"\s*'|'|\s)+(?=\$|\w+=|@)/, '').trim())
      .filter(line => line && !/^\$ErrorActionPreference\b/i.test(line));
    const firstLine = cleanedLines.find(Boolean) || '';
    return clip(firstLine, 64);
  }
  if (editRunning && activity) {
    const paths = [];
    if (Array.isArray(activity.changes)) {
      for (const ch of activity.changes) { const p = ch?.path || ch?.filePath; if (p) paths.push(p); }
    } else if (activity.changes && typeof activity.changes === 'object') {
      paths.push(...Object.keys(activity.changes));
    }
    const single = activity.path || activity.filePath;
    if (!paths.length && single) paths.push(single);
    if (paths.length) {
      const base = String(paths[0]).replace(/\\/g, '/').split('/').pop() || paths[0];
      return clip(paths.length > 1 ? `${base} 等 ${paths.length} 个文件` : base, 48);
    }
  }
  for (let i = (activeItems?.length || 0) - 1; i >= 0; i--) {
    const item = activeItems[i];
    if (item?.type !== 'agentMessage' || !item.text) continue;
    const lines = String(item.text).split(/\r?\n/).map(line => line.trim().replace(/^[#>*\-•\s]+/, '').trim()).filter(Boolean);
    if (lines.length) return clip(lines[lines.length - 1], 60);
  }
  return '';
}

function renderTurn(turn, options = {}) {
  const dockedId=options?.dockedQuestionId||null;
  const hasPendingApproval=Boolean(options?.hasPendingApproval);
  const user = turn.items.find(item => item.type === 'userMessage');
  const result = turnResult(turn);
  const pendingQuestions=(turn.segments?.at(-1)?.items || turn.items).filter(item=>item.questions?.length && !item.questions.every(question=>typeof item.questionAnswers?.[question.id] === 'string') && ['inProgress','running','waiting_input'].includes(turn.status));
  const history = turn.items.filter(item => item !== user && item !== result && item.type !== 'reasoning' && !pendingQuestions.includes(item));
  for (const notice of turn.notices || []) if (!history.some(item=>item.id === notice.id)) history.push({...notice,type:notice.kind});
  history.sort((a,b)=>(a.at || 0)-(b.at || 0));
  const rows = displayTimelineRows(history);
  const turnKey = String(turn.turnId || turn.id || 'turn');
  const chevronSvg = typeof CHEVRON_DOWN_SVG === 'string' ? CHEVRON_DOWN_SVG : '›';
  const html = [];
  if (user) html.push(renderTimelineItem(user, `${turnKey}:user`));
  const workLabel = codexWorkHeaderLabel(turn);
  const hasStart = Boolean(turn.segments ? turn.segments.some(segment => turnStartedAt(segment)) : turnStartedAt(turn));
  const duration = turnDuration(turn);
  // Keep replies and current activity visible; consecutive process records use
  // the same disclosure keys while running and after completion.
  if (turnIsProcessing(turn)) {
    const activeItems=turn.items.filter(item=>item!==user && item.type!=='reasoning');
    for (const notice of turn.notices || []) if (!activeItems.some(item=>item.id===notice.id)) activeItems.push({...notice,type:notice.kind});
    activeItems.sort((a,b)=>(a.at || 0)-(b.at || 0));
    const liveRows = displayTimelineRows(activeItems);
    const liveParts = [];
    const outsideQuestions = [];
    for (const row of liveRows) {
      if (row.questions?.length && pendingQuestions.includes(row)) {
        outsideQuestions.push(row);
        continue;
      }
      liveParts.push(row.type==='processGroup'
        ? renderLiveProcessGroup(row.items,`${turnKey}:process:${row.items[0].id}`)
        : row.questions?.length ? renderQuestion(row,`${turnKey}:question:${row.id}`,true)
        : row.type === 'agentMessage' ? renderIntermediateMessage(row, `${turnKey}:item:${row.id}`)
        : renderTimelineItem(row,`${turnKey}:item:${row.id}`));
    }
    if (!result) {
      const waitingApproval = Boolean(turn.status === 'waiting_approval' || hasPendingApproval);
      const waitingInput = Boolean(turn.status === 'waiting_input');
      const paused = waitingApproval || waitingInput;
      const activity=(!paused&&currentCommand(turn))||turn.activity,reconnect=!paused && activity?.kind==='reconnect';
      const actKind=activity?processKind({...activity,type:activity.type||activity.kind}):'';
      const command=Boolean(activity&&!paused&&actKind==='command');
      const running=Boolean(command&&['inProgress','running'].includes(activity.status));
      const editRunning=Boolean(activity&&!paused&&actKind==='edit'&&['inProgress','running'].includes(activity.status));
      const icon=waitingApproval
        ? `<span class="t3-live-icon is-warning" aria-hidden="true">${typeof T3_APPROVAL_ICON_SVG==='string'?T3_APPROVAL_ICON_SVG:'!'}</span>`
        : reconnect
          ? '<span class="t3-live-icon" aria-hidden="true">⌁</span>'
          : running
            ? `<span class="t3-live-icon" aria-hidden="true">${CODEX_TERMINAL_SVG}</span>`
            : editRunning
              ? `<span class="t3-live-icon" aria-hidden="true">${CODEX_EDIT_SVG}</span>`
              : `<span class="t3-live-icon" aria-hidden="true">${CODEX_THINKING_SVG}</span>`;
      const label=waitingApproval
        ? '等待你审批…'
        : waitingInput
          ? '等待你回答…'
          : running
            ? liveCommandLabel(activity.command || activity.input)
            : command && !running
              ? '思考中…'
              : liveActivityLabel(activity);
      const useShimmer=!reconnect && !paused;
      const previewText=useShimmer && typeof liveActionPreviewText==='function' ? liveActionPreviewText(activity,activeItems,{running,editRunning}) : '';
      const previewHtml=previewText && previewText!==label ? `<span class="t3-live-preview${running||editRunning?' is-mono':''}" title="${escapeHtml(previewText)}">${escapeHtml(previewText)}</span>` : '';
      const live=`${icon}<span class="turn-live-label${useShimmer?' t3-shimmer-text':''}">${escapeHtml(label)}</span>${previewHtml}`;
      if(running){
        const key=`${turnKey}:activity:${activity.id || 'command'}`,item={...activity,...turn.items.find(item=>item.id===activity.id),type:activity.type || activity.kind};
        const detail=state.openDetailKeys.has(key)?`<div class="process-detail-label">正在执行 · ${renderCommandClock(item,true)}</div>${processItemDetails(item)}`:'';
        liveParts.push(`<details class="turn-live-command t3-live-row" data-detail-key="${escapeHtml(key)}"><summary class="turn-live">${live}</summary><div class="process-item-detail">${detail}</div></details>`);
      }else liveParts.push(`<div class="turn-live t3-live-row${reconnect ? ' is-reconnecting' : ''}" role="status" data-node-key="${escapeHtml(`${turnKey}:live`)}">${live}</div>`);
      if (reconnect && activity.detail) liveParts.push(`<div class="runtime-detail" data-node-key="${escapeHtml(`${turnKey}:retry-detail`)}">${escapeHtml(activity.detail)}</div>`);
    }
    const headerPaused = Boolean(turn.status === 'waiting_approval' || hasPendingApproval || turn.status === 'waiting_input');
    const headerSpan = `<span class="t3-work-label${!headerPaused?' t3-shimmer-text':''}"${hasStart ? ` data-processing-kind="t3-work" data-processing-since="${turnProcessingSince(turn)}"` : ''}>${escapeHtml(workLabel)}</span>`;
    if (liveRows.some(row => !(row.questions?.length && pendingQuestions.includes(row)))) {
      const liveWorkKey = `${turnKey}:live-work`;
      const liveOpen = !state.closedLiveWorkKeys?.has(liveWorkKey);
      html.push(`<details class="turn-history t3-work-toggle is-running${headerPaused?' is-paused':''}" data-detail-key="${escapeHtml(liveWorkKey)}"${liveOpen ? ' open' : ''}><summary>${headerSpan}<span class="t3-work-chevron" aria-hidden="true">${chevronSvg}</span></summary><div class="turn-history-body t3-work-body">${liveParts.join('')}</div></details>`);
    } else {
      if (hasStart) html.push(`<div class="turn-timing t3-work-static" data-node-key="${escapeHtml(`${turnKey}:timing`)}">${headerSpan}</div>`);
      html.push(...liveParts);
    }
    for (const question of outsideQuestions) if (question.id !== dockedId) html.push(renderQuestion(question,`${turnKey}:question:${question.id}`,false));
    if (turn.alert && (!turn.alert.retrying || turn.activity?.kind!=='reconnect')) html.push(renderExecutionAlert(turn.alert,`${turnKey}:alert`));
    return `<section class="turn" data-turn-id="${escapeHtml(turn.turnId || turn.id)}">${html.join('')}</section>`;
  }
  if (history.length) {
    const historyKey = `${turnKey}:history`;
    const deferredWorkItem = history.find(item => item.type === 'turnWorkSummary');
    const isOpen = state.openDetailKeys.has(historyKey);
    if (isOpen && deferredWorkItem && state.activeSessionId) {
      void loadDeferredTurnEvents(state.activeSessionId, turnKey);
    }
    const body = isOpen
      ? (deferredWorkItem
        ? '<p class="muted" style="padding:6px 0">正在加载本轮过程记录…</p>'
        : rows.map(row => row.type === 'processGroup'
          ? renderProcessGroup(row.items, `${turnKey}:process:${row.items[0].id}`)
          : row.questions?.length ? renderQuestion(row,`${turnKey}:question:${row.id}`,!turnIsProcessing(turn))
          : row.type === 'agentMessage' ? renderIntermediateMessage(row, `${turnKey}:reply:${row.id}`)
          : renderTimelineItem(row, `${turnKey}:item:${row.id}`)).join(''))
      : '';
    const deferredAttr = deferredWorkItem ? ` data-deferred-turn-id="${escapeHtml(turnKey)}"` : '';
    html.push(`<details class="turn-history t3-work-toggle" data-detail-key="${escapeHtml(historyKey)}"${deferredAttr}><summary><span class="t3-work-label">${escapeHtml(workLabel)}</span><span class="t3-work-chevron" aria-hidden="true">${chevronSvg}</span></summary><div class="turn-history-body t3-work-body">${body}</div></details>`);
  } else if (duration) {
    html.push(`<div class="turn-timing t3-work-static" data-node-key="${escapeHtml(`${turnKey}:timing`)}"><span class="t3-work-label">${escapeHtml(workLabel)}</span></div>`);
  }
  if (result) html.push(`<div class="turn-result" data-node-key="${escapeHtml(`${turnKey}:result`)}">${renderTimelineItem(result, `${turnKey}:result-message`, { turnId: turn.turnId || turn.id, completedAt: turn.completedAt || result.at || turn.at, isStreaming: false })}</div>`);
  for (const question of pendingQuestions) if (question.id !== dockedId) html.push(renderQuestion(question,`${turnKey}:question:${question.id}`));
  if (turn.alert && (!turn.alert.retrying || turn.activity?.kind !== 'reconnect')) html.push(renderExecutionAlert(turn.alert,`${turnKey}:alert`));
  if (!result && !history.length && turn.status === 'completed') html.push('<div class="system-row">本回合没有文本回复</div>');
  return `<section class="turn" data-turn-id="${escapeHtml(turn.turnId || turn.id)}">${html.join('')}</section>`;
}

function timelineTurns(timeline) {
  const turns = [];
  const byId = new Map();
  let current = null;
  let sequence = 0;
  const createTurn = (turnId, item) => {
    const turn = { id: turnId || `turn-${sequence}`, turnId: turnId || null, items: [], order: sequence++, at: item?.at || 0 };
    turns.push(turn);
    if (turnId) byId.set(turnId, turn);
    return turn;
  };
  const add = (turn, item) => {
    turn.items.push(item);
    if (!turn.at || (item.at && item.at < turn.at)) turn.at = item.at;
    current = turn;
  };
  for (const item of timeline) {
    const turnId = item.turnId || item.turn_id || null;
    if (item.type === 'userMessage') {
      let turn = turnId ? byId.get(turnId) : null;
      if (!turn) turn = createTurn(turnId, item);
      if (turnId) { turn.turnId = turnId; byId.set(turnId, turn); }
      add(turn, item);
      continue;
    }
    let turn = turnId ? byId.get(turnId) : null;
    if (!turn && turnId && current && !current.turnId) {
      current.turnId = turnId;
      byId.set(turnId, current);
      turn = current;
    }
    if (!turn) turn = turnId ? createTurn(turnId, item) : current || createTurn(null, item);
    if (turnId && !turn.turnId) { turn.turnId = turnId; byId.set(turnId, turn); }
    add(turn, item);
  }
  return turns.sort((a, b) => a.order - b.order);
}

function conversationTurns(turns) {
  const groups=[];
  for(const turn of turns) {
    const previous=groups.at(-1);
    if(!previous || turn.items.some(item=>item.type==='userMessage')) {groups.push(turn);continue;}
    // Continued segments without another user input belong to the same
    // visible round. Keep its first identity stable as later segments arrive.
    groups[groups.length-1]={...turn,id:previous.id,turnId:previous.turnId,order:previous.order,at:previous.at,
      startedAt:previous.startedAt,completedAt:turn.completedAt || null,
      items:[...previous.items,...turn.items],segments:[...(previous.segments || [previous]),turn],
      activity:turn.activity || null,alert:turn.alert || null,
      notices:[...(previous.notices || []),...(turn.notices || [])]};
  }
  return groups;
}

function renderTimelineItem(item, keyPrefix = 'process', turnMeta = null) {
  if (item.type === 'turnWorkSummary') {
    const turnId = String(turnMeta?.turnId || item.turnId || item.turn_id || String(item.id || '').replace(/^work-summary:|:earlier$/g, ''));
    const count = Number(item.deferredWorkCount) || 0;
    const isOpen = state.openDetailKeys.has(keyPrefix);
    if (isOpen && turnId && state.activeSessionId) void loadDeferredTurnEvents(state.activeSessionId, turnId);
    const chevronSvg = typeof CHEVRON_DOWN_SVG === 'string' ? CHEVRON_DOWN_SVG : '›';
    const label = item.earlierOnly ? `已折叠更早的 ${count} 项执行过程，点击展开` : `已折叠 ${count} 项执行过程，点击展开`;
    return `<details class="turn-history t3-work-toggle t3-earlier-work" data-detail-key="${escapeHtml(keyPrefix)}" data-deferred-turn-id="${escapeHtml(turnId)}"${isOpen ? ' open' : ''}><summary><span class="t3-work-label">${escapeHtml(label)}</span><span class="t3-work-chevron" aria-hidden="true">${chevronSvg}</span></summary><div class="turn-history-body t3-work-body">${isOpen ? '<p class="muted" style="padding:6px 0">正在加载更早的过程记录…</p>' : ''}</div></details>`;
  }
  if (item.type === 'userMessage') {
    const session=activeSession(),edit=drafts.get(session?.id).edit;
    if(edit?.messageId===item.id)return renderMessageEditor(session,edit,keyPrefix);
    const msgDomId=String(item.id || `user-${item.at || 0}`);
    const isBusy=['running','starting','waiting_approval','waiting_input','interrupting'].includes(session?.status);
    const editable=!state.restoringPreview && !session?.cachedPreview && session?.editableMessages?.some(message=>message.id===item.id);
    const canEditNow=Boolean(editable && !edit && !isBusy);
    const editTitle=isBusy?'当前回合运行中，完成后可从这里编辑':editable?'从这里编辑':'请等待对话加载完成';
    const context=item.context?.length ? `<span class="message-context">${item.context.map(ref=>`<span class="context-chip">${ref.kind==='skill' ? '$' : '@'}${escapeHtml(ref.name)}</span>`).join('')}</span>` : '';
    const timeText=formatMessageTime(item.at);
    const timeSpan=timeText?`<span class="user-msg-time">${escapeHtml(timeText)}</span>`:'';
    const editAction=`<button class="message-action-btn" type="button" data-edit-message="${escapeHtml(item.id)}" aria-label="从这里编辑" title="${escapeHtml(editTitle)}"${canEditNow ? '' : ' disabled'}>${CODEX_EDIT_SVG}</button>`;
    const copy=`<button class="message-action-btn message-copy-action" type="button" data-copy-message="${escapeHtml(item.id)}" aria-label="复制消息" title="复制消息">${CODEX_COPY_SVG}</button>`;
    const linkAction=`<button class="message-action-btn" type="button" data-copy-prompt-link="${escapeHtml(msgDomId)}" aria-label="复制提示链接" title="复制提示链接">${CODEX_LINK_SVG}</button>`;
    const bubbleBody=item.text ? (typeof renderSentCitationsHtml==='function' ? renderSentCitationsHtml(item.text,s=>renderMarkdown(s)) : renderMarkdown(item.text)) : '';
    return `<div class="message you user-message" data-message-id="${escapeHtml(msgDomId)}" data-node-key="${escapeHtml(keyPrefix)}"><div class="bubble markdown">${context}${renderImages(item.images,keyPrefix+':images')}${renderAttachments(item.attachments,item.text || '')}${bubbleBody}</div><div class="user-message-actions">${timeSpan}<div class="user-msg-btn-group">${editAction}${copy}${linkAction}</div></div></div>`;
  }
  if (item.type === 'agentMessage') {
    const session=activeSession();
    const effectiveTurnId=turnMeta?.turnId || item.turnId || item.turn_id || '';
    const msgDomId=String(item.id || `assistant-${effectiveTurnId || item.at || 0}`);
    const isStreaming=Boolean(turnMeta?.isStreaming);
    const hasText=Boolean((item.text || '').trim());
    const isBusy=['running','starting','waiting_approval','waiting_input','interrupting'].includes(session?.status);
    const isForkingThis=Boolean(forkingTurnKey && effectiveTurnId && forkingTurnKey===`${session?.id}:${effectiveTurnId}`);
    const canFork=Boolean(!state.restoringPreview && !session?.cachedPreview && session?.threadId && effectiveTurnId && !isBusy && !forkingTurnKey);
    const forkTitle=isForkingThis?'正在分叉…':isBusy?'当前回合运行中，完成后可从这条回复分叉':'从这条回复分叉';
    const timeText=formatMessageTime(turnMeta?.completedAt || item.completedAt || item.at);
    const footer=isStreaming ? '' : `<div class="assistant-message-actions"><button class="message-action-btn message-copy-action" type="button" data-copy-message="${escapeHtml(item.id)}" aria-label="复制消息" title="复制消息">${CODEX_COPY_SVG}</button><button class="message-action-btn message-fork-action${isForkingThis?' is-forking':''}" type="button" data-fork-turn="${escapeHtml(effectiveTurnId)}" data-fork-message="${escapeHtml(item.id)}" aria-label="从这条回复分叉" title="${escapeHtml(forkTitle)}"${canFork?'':' disabled'}>${CODEX_FORK_SVG}</button><button class="message-action-btn message-reply-action" type="button" data-reply-message="${escapeHtml(item.id)}" data-reply-dom-id="${escapeHtml(msgDomId)}" aria-label="回复这条回答" title="回复这条回答"${hasText?'':' disabled'}>${CODEX_REPLY_SVG}</button><button class="message-action-btn message-export-action" type="button" data-export-markdown="${escapeHtml(item.id)}" aria-label="导出为 Markdown" title="导出为 Markdown"${hasText?'':' disabled'}>${CODEX_DOWNLOAD_SVG}</button>${timeText?`<span class="assistant-msg-time">${escapeHtml(timeText)}</span>`:''}</div>`;
    return `<div class="message assistant" data-message-id="${escapeHtml(msgDomId)}" data-node-key="${escapeHtml(keyPrefix)}"><div class="bubble markdown">${renderImages((item.images || []).filter(image=>!(item.text || '').includes(image.ref || image.url)),keyPrefix+':images')}${renderAttachments(item.attachments,item.text || '')}${renderMarkdown(item.text || (item.images?.length || item.attachments?.length ? '' : '正在生成输出…'))}</div>${footer}</div>`;
  }
  if (item.type === 'processGroup') return renderProcessGroup(item.items, keyPrefix);
  if (item.type === 'plan') {
    const checklist = renderT3PlanChecklist(item, `${keyPrefix}:plan`, { defaultOpen: true });
    if (checklist) return checklist;
    return `<details class="t3-plan-inline"><summary><span aria-hidden="true">${CODEX_LIST_TODO_SVG}</span><span>任务计划</span></summary><div class="markdown" style="padding:8px 12px;border-top:1px solid rgba(255,255,255,.06)">${renderMarkdown(item.text || '')}</div></details>`;
  }
  if (item.type === 'system') return `<div class="system-row">${escapeHtml(item.text)}</div>`;
  return '';
}

let renderedSessionId = null;
const initializedDetails = new WeakSet();
const timelineViewport = new TimelineViewport();

function renderTimeline(view, session = null) {
  const messages = $('messages');
  const key = session?.id || 'empty';
  if(renderedSessionId!==key)resetImageVisibility();
  const latestUser = (view.timeline || []).filter(item => item.type === 'userMessage').at(-1);
  const scroll = timelineViewport.capture(messages, key, latestUser ? String(latestUser.id || `user-${latestUser.at || 0}`) : null);
  latestNavigation?.before(key,JSON.stringify((view.timeline || []).map(item=>[item.id,item.text?.length,item.status,item.aggregatedOutput?.length])),scroll);
  const turns = timelineTurns(view.timeline || []);
  const metadata = new Map((session?.turns || []).map(turn => [turn.id, turn]));
  for (const turn of turns) {
    Object.assign(turn, metadata.get(turn.turnId) || {});
    if (!turn.status) turn.status = turn === turns.at(-1)
      ? ({ done: 'completed', running: 'inProgress', starting: 'inProgress', waiting_approval: 'inProgress', waiting_input:'waiting_input', failed: 'failed' })[view.status] || 'completed'
      : 'completed';
  }
  const latestTurn = turns.at(-1);
  if (latestTurn && view.status === 'waiting_input' && ['inProgress','running'].includes(latestTurn.status)) latestTurn.status='waiting_input';
  if (latestTurn && ['inProgress','running'].includes(latestTurn.status) && view.activity && (view.activity.at || 0) >= (latestTurn.activity?.at || 0)) latestTurn.activity=view.activity;
  const total = Math.max(session?.turnCount || 0, turns.length);
  const initialLimit=initialHistoryLimit(session);
  const requestedLimit = state.timelineLimits.get(key) || initialLimit;
  const currentLimit = requestedLimit === 'all' ? total : Math.min(requestedLimit, total || initialLimit);
  const visibleTurns = conversationTurns(turns).slice(-currentLimit);
  const historyError = session?.historyFetchError || session?.historyError;
  const loadingHistory = session && !historyError && !session.events?.length && (session.historyLoaded || session.historyRequested);
  const activeQ=session && !session.cachedPreview ? findActivePendingQuestion(session,view) : null;
  activeDockedQuestion=activeQ;
  const rows = [];
  if (total > initialLimit) {
    const all = currentLimit >= total;
    const busy = loadingHistory || session?.historyRequested && turns.length < currentLimit;
    const controls = all ? '<button class="timeline-btn" id="recentTimeline" type="button">只看最近 ' + initialLimit + ' 个回合</button>'
      : '<button class="timeline-btn" id="expandTimelineMore" type="button">展开更早 15 个回合</button><button class="timeline-btn" id="showAllTimeline" type="button">查看全部</button>';
    const summaryText = all ? '已显示全部 ' + total + ' 个回合' : '已显示最近 ' + visibleTurns.length + ' / 共 ' + total + ' 个回合';
    rows.push({key:'pagination',html:'<div class="history-divider" data-node-key="turn-pagination"><span>' + summaryText + '</span><div>' + (busy ? '<span class="muted">正在加载更早回合…</span>' : controls) + '</div></div>'});
  }
  if (loadingHistory) rows.push({key:'loading',html:'<div class="system-row" role="status" data-node-key="history-loading">正在加载对话…</div>'});
  if (historyError) rows.push({key:'history-error',html:`<div class="system-row" role="status">${escapeHtml(historyError)} <button class="timeline-btn" id="retrySessionHistory" type="button">重试读取</button></div>`});
  const lastVisTurn = visibleTurns.at(-1);
  for (const turn of visibleTurns) rows.push({key:'turn:'+turn.id,html:renderTurn(turn,{dockedQuestionId:activeQ?.item?.id||null,hasPendingApproval:Boolean(view?.approval) && turn===lastVisTurn})});
  const latestVisTurn = visibleTurns.at(-1);
  if (Array.isArray(view?.plan) && view.plan.length && !(latestVisTurn?.items || []).some(it => it.type === 'plan')) {
    const planHtml = renderT3PlanChecklist(view.plan, `${key}:live-plan`, { defaultOpen: true });
    if (planHtml) rows.push({ key: 'live-plan', html: `<div class="turn t3-live-plan-turn">${planHtml}</div>` });
  }
  const edit=drafts.get(session?.id).edit;
  if(edit && !(view.timeline || []).some(item=>item.type==='userMessage' && item.id===edit.messageId))rows.push({key:'edit-recovery',html:renderMessageEditor(session,edit,'edit-recovery-'+edit.messageId)});
  rows.push({key:'error',html:renderViewError(view,visibleTurns)});
  if(!session && state.draftNewThread){
    const d=state.draftNewThread;
    rows.push({
      key:'draft-welcome',
      html:`<div class="draft-new-welcome" data-node-key="draft-new-welcome">${projectBadgeHtml(d.projectName,'draft-welcome-badge')}<h2 class="draft-welcome-title">要在 ${escapeHtml(d.projectName)} 里做什么？</h2>${d.cwd?`<code class="draft-welcome-path" title="${escapeHtml(d.cwd)}">${escapeHtml(d.cwd)}</code>`:''}<p class="draft-welcome-hint">发送第一条消息后自动创建对话并同步到桌面 Codex</p><div class="draft-welcome-actions"><button type="button" class="draft-welcome-btn" data-draft-switch-project>切换项目</button><button type="button" class="draft-welcome-btn" data-draft-advanced>高级设置…</button><button type="button" class="draft-welcome-btn is-subtle" data-draft-cancel>取消</button></div></div>`
    });
  }
  if(!rows.some(row=>row.html))rows.push({key:'empty',html:'<div class="system-row">' + (session?.historyRequested ? '正在读取对话…' : '选择一个对话开始') + '</div>'});
  const changed = syncHtmlParts(messages, rows);
  renderedSessionId = key;
  const bindDraftWelcomeButtons = () => {
    const switchBtn = messages?.querySelector?.('[data-draft-switch-project]');
    if (switchBtn) switchBtn.onclick = () => { requestCatalog(newTaskDeviceId()); codexNewThreadPalette?.open(); };
    const advBtn = messages?.querySelector?.('[data-draft-advanced]');
    if (advBtn) advBtn.onclick = () => openModal();
    const cancelBtn = messages?.querySelector?.('[data-draft-cancel]');
    if (cancelBtn) cancelBtn.onclick = () => exitDraftNewThread();
  };
  bindDraftWelcomeButtons();
  if (!changed) {
    if (scroll.switched || scroll.positionInput) timelineViewport.restore(messages, scroll);
    latestNavigation?.after();
    renderComposerQuestionTray(session, activeQ);
    maybeJumpToLinkedMessage(session);
    return;
  }
  bindMessageEditors(messages,session);
  mediaCards.bind(messages);
  messages.dataset.renderRevision = String(Number(messages.dataset.renderRevision || 0) + 1);
  for (const detail of messages.querySelectorAll('details[data-detail-key]')) {
    if (initializedDetails.has(detail)) continue;
    initializedDetails.add(detail);
    if (state.openDetailKeys.has(detail.dataset.detailKey)) detail.open = true;
  }
  const expand = limit => expandSessionTimeline(session, limit, view);
  if ($('expandTimelineMore')) $('expandTimelineMore').onclick = () => expand(Math.min(total, currentLimit + 15));
  if ($('showAllTimeline')) $('showAllTimeline').onclick = () => expand('all');
  if ($('recentTimeline')) $('recentTimeline').onclick = () => expand(initialLimit);
  if ($('retrySessionHistory')) $('retrySessionHistory').onclick = () => {
    const current = activeSession();
    if (current?.historyError) return requestSessionHistory(current, requestedHistoryLimit(current));
    return ensureSessionHistory(current);
  };
  bindQuestions(messages);
  timelineViewport.restore(messages, scroll);
  latestNavigation?.after();
  codexMinimap?.update();
  renderComposerQuestionTray(session, activeQ);
  maybeJumpToLinkedMessage(session);
  if (typeof syncCitationHighlights === 'function') syncCitationHighlights(messages, codexCitationsBySession.get(key) || []);
  codexThreadFind?.refresh?.();
}
async function expandSessionTimeline(session, limit, view = null) {
  if (!session) return;
  const key = session.id;
  state.timelineLimits.set(key, limit);
  const currentTurns = (session.turns || []).length;
  const total = Math.max(session.turnCount || 0, currentTurns);
  if (session.source === 'imported' && (limit === 'all' ? currentTurns < total : limit > currentTurns)) {
    await requestSessionHistory(session, limit);
  }
  if (activeSession()?.id === key) renderTimeline(view || viewFor(session), session);
}
function maybeLoadEarlierHistory() {
  if (typeof window === 'undefined' || inspectorModeRef === 't3') return;
  const messages = $('messages'), session = activeSession();
  if (!messages || !session || session.source !== 'imported' || !session.historyLoaded || session.historyRequested || session.cachedPreview) return;
  if (state.historyLoads.has(session.id) || Date.now() < autoHistoryCooldownUntil) return;
  const total = Math.max(session.turnCount || 0, (session.turns || []).length);
  const currentLimit = requestedHistoryLimit(session);
  if (currentLimit === 'all' || Number(currentLimit) >= total) return;
  if (messages.scrollTop <= 360) {
    autoHistoryCooldownUntil = Date.now() + 600;
    const nextLimit = Math.min(total, (Number(currentLimit) || initialHistoryLimit(session)) + 15);
    void expandSessionTimeline(session, nextLimit);
  }
}
function maybeJumpToLinkedMessage(session) {
  if (!state.jumpToMessageId || !session || session.id !== state.activeSessionId) return;
  const messages = $('messages');
  if (!messages) return;
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(state.jumpToMessageId) : state.jumpToMessageId.replace(/"/g, '\\"');
  const target = messages.querySelector(`[data-message-id="${escaped}"]`);
  if (target) {
    state.jumpToMessageId = null;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    target.classList.add('message-link-highlight');
    setTimeout(() => target.classList.remove('message-link-highlight'), 2200);
    return;
  }
  if (session.historyLoaded && !session.historyRequested && !session.cachedPreview && requestedHistoryLimit(session) !== 'all') {
    void expandSessionTimeline(session, 'all');
  }
}

function renderCodexRelationsPanel(session){
  if(inspectorModeRef==='t3')return;
  const rel=session?codexRelationsCache.get(session.id):null;
  const subagents=rel?.subagents||[],sideChats=rel?.sideChats||[];
  updateInspectorBadge(subagents.length+sideChats.length);
  if($('inspectorBranch'))$('inspectorBranch').textContent=rel?.branch||'—';
  const badge=$('inspectorChangesBadge');
  if(badge){badge.hidden=true;badge.textContent='';}
  const insertions=Number(rel?.insertions)||0,deletions=Number(rel?.deletions)||0;
  const diffStats=$('inspectorDiffStats');
  if(diffStats){
    const fmt=new Intl.NumberFormat('en-US');
    syncHtml(diffStats,(insertions||deletions)?`<span class="diff-add">+${fmt.format(insertions)}</span><span class="diff-del">-${fmt.format(deletions)}</span>`:'');
  }
  if(typeof updateInspectorDiffPopover==='function')updateInspectorDiffPopover(rel?.breakdown||null,insertions,deletions);
  const newSideBtn=$('inspectorNewSidechatBtn');
  if(newSideBtn){
    newSideBtn.hidden=!session;
    newSideBtn.onclick=()=>{
      if(!session)return;
      setInspectorOpen(false);
      sideChatCtrl?.openSideChat({mode:'codex',parentId:session.id,parentTitle:session.title||'主对话',createNew:true,sideChats});
    };
  }
  const parentRow=$('inspectorParentRow');
  if(parentRow){
    const parentSession=(rel?.parentSessionId?state.sessions.find(s=>s.id===rel.parentSessionId):null)
      ||(rel?.parentThreadId?state.sessions.find(s=>s.threadId===rel.parentThreadId):null);
    parentRow.hidden=!parentSession;
    if(parentSession){
      if($('inspectorParentTitle'))$('inspectorParentTitle').textContent=parentSession.title||'返回主对话';
      parentRow.onclick=()=>{setInspectorOpen(false);void openSession(parentSession.id);};
    }
  }
  if($('inspectorSubagentsCount'))$('inspectorSubagentsCount').textContent=String(subagents.length);
  const subList=$('inspectorSubagentsList');
  if(subList){
    if(!subagents.length){
      syncHtml(subList,'<div class="muted rel-empty">暂无子代理记录</div>');
    }else{
      syncHtml(subList,subagents.map(sub=>{
        const status=sub.archived?'已归档':'完成';
        return `<button type="button" class="rel-subagent-row" data-codex-subagent="${escapeHtml(sub.id)}"><span class="rel-row-main"><i class="t3-dot idle"></i><span class="rel-row-text"><span class="rel-row-title">${escapeHtml(sub.title)}</span><small class="rel-row-sub">${escapeHtml(sub.model||'子代理')}</small></span></span><span class="rel-status">${status}</span></button>`;
      }).join(''));
      subList.querySelectorAll('[data-codex-subagent]').forEach(btn=>btn.onclick=()=>{if(session)void openCodexSubagent(session.id,btn.dataset.codexSubagent);});
    }
  }
  const sideList=$('inspectorSidechatsList');
  if($('inspectorSidechatsSection'))$('inspectorSidechatsSection').hidden=!session;
  if(sideList){
    if(!sideChats.length){
      syncHtml(sideList,'<div class="muted rel-empty">暂无侧聊</div>');
    }else{
      syncHtml(sideList,sideChats.map(chat=>{
        const target=(chat.sessionId?state.sessions.find(s=>s.id===chat.sessionId):null)||state.sessions.find(s=>s.threadId===chat.id||s.id===chat.id);
        const running=chat.status==='running'||chat.status==='starting';
        return `<button type="button" class="rel-sidechat-row" data-codex-sidechat="${escapeHtml(target?.id||chat.id)}"${target?'':' disabled'}><span class="rel-row-main"><span class="inspector-icon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/></svg></span><span class="rel-row-text"><span class="rel-row-title">${escapeHtml(chat.title)}</span></span></span><span class="rel-status${running?' running':''}">${chat.archived?'已归档':running?'运行中':'完成'}</span></button>`;
      }).join(''));
      sideList.querySelectorAll('[data-codex-sidechat]').forEach(btn=>btn.onclick=()=>{
        setInspectorOpen(false);
        sideChatCtrl?.openSideChat({mode:'codex',parentId:session?.id,parentTitle:session?.title||'主对话',sideChatId:btn.dataset.codexSidechat,sideChats});
      });
    }
  }
  if(inspectorModeRef!=='t3'&&session?.id===state.activeSessionId&&typeof sideChatCtrl!=='undefined'&&sideChatCtrl?.syncParentContext){
    sideChatCtrl.syncParentContext({mode:'codex',parentId:session.id,parentTitle:session.title||'',sideChats});
  }
}

async function loadCodexRelations(session,{force=false,includeGit=isInspectorOpen()}={}){
  if(!session||inspectorModeRef==='t3'){if(inspectorModeRef!=='t3')updateInspectorBadge(0);return;}
  const cached=codexRelationsCache.get(session.id);
  if(!force&&cached&&(!includeGit||cached.gitLoaded)){renderCodexRelationsPanel(session);return;}
  const loadKey=`${session.id}:${includeGit?'git':'meta'}`;
  if(codexRelationsLoads.has(loadKey))return;
  codexRelationsLoads.add(loadKey);
  try{
    const data=await api(`/api/sessions/${encodeURIComponent(session.id)}/relations${includeGit?'?git=1':'?git=0'}`);
    codexRelationsCache.set(session.id,{...data,gitLoaded:includeGit||Boolean(data?.gitLoaded)});
    if(activeSession()?.id===session.id&&inspectorModeRef!=='t3')renderCodexRelationsPanel(session);
  }catch{/* keep previous cache */}
  finally{codexRelationsLoads.delete(loadKey);}
}

async function openCodexSubagent(sessionId,subagentId){
  openSubagentModal({title:'子代理详情',meta:'正在读取…',items:[]});
  try{
    const data=await api(`/api/sessions/${encodeURIComponent(sessionId)}/subagents/${encodeURIComponent(subagentId)}`);
    const meta=[data.model,data.agentPath].filter(Boolean).join(' · ')||'Codex 子代理';
    openSubagentModal({title:data.title||'子代理详情',meta,items:data.items||[],formatText:text=>renderMarkdown(text)});
  }catch(error){
    openSubagentModal({title:'子代理详情',meta:'读取失败',items:[{type:'assistant_message',text:error.message||'无法读取子代理记录'}]});
  }
}

function renderInspector(session, view) {
  if(inspectorModeRef==='t3')return;
  const selected = device(session?.deviceId || state.selectedDeviceId);
  const rel=session?codexRelationsCache.get(session.id):null;
  if($('contextDevice'))$('contextDevice').textContent = rel?.hostName || selected?.name || '—';
  const cwdEl=$('contextCwd');
  if(cwdEl){
    const rawCwd=session?.cwd || selected?.cwd || '';
    cwdEl.textContent = rawCwd ? '本地工作副本' : '—';
    if(cwdEl.parentElement)cwdEl.parentElement.title=rawCwd || '工作目录';
  }
  if($('inspectorModelRow'))$('inspectorModelRow').hidden=false;
  if($('contextModel'))$('contextModel').textContent = codexSettingsLabel(session || {}, state.catalogs.get(session?.deviceId));
  if($('contextThread'))$('contextThread').textContent = view?.threadId || session?.threadId || '等待创建';
  const hasPlan=Boolean(view?.plan?.length);
  if($('inspectorPlanDetails'))$('inspectorPlanDetails').hidden=!hasPlan;
  if($('planList'))syncHtml($('planList'), hasPlan ? view.plan.map(step => `<div class="plan-row ${step.status}">${step.status === 'completed' ? '✓' : step.status === 'inProgress' ? '→' : '•'} ${escapeHtml(step.step)}</div>`).join('') : '<div class="muted">等待 Codex 提供计划</div>');
  const changes=view?.fileChanges||[];
  const relChanges=rel?.changedFiles||[];
  const displayChanges=relChanges.length
    ? relChanges.map(c=>({path:c.path||'',status:c.status||'M',additions:Number(c.additions)||0,deletions:Number(c.deletions)||0}))
    : changes.map(c=>({path:c.path||'',status:c.kind||'M',additions:Number(c.additions)||0,deletions:Number(c.deletions)||0}));
  const totalFiles=Number(rel?.totalFiles ?? displayChanges.length) || displayChanges.length;
  const relIns=Number(rel?.insertions)||0,relDel=Number(rel?.deletions)||0;
  if($('inspectorChangesCount'))$('inspectorChangesCount').textContent=totalFiles
    ? ((relIns||relDel) ? '未提交的更改' : `未提交的更改 · ${totalFiles} 个文件`)
    : (rel?.gitLoaded?'无改动':'');
  const numFmt=new Intl.NumberFormat('en-US');
  const openCodexDiff=(filePath=null)=>{
    if(!session||typeof openDiffModal!=='function')return;
    void openDiffModal({
      title:`${session.projectName||'Codex'} · 更改`,
      files:displayChanges,
      initialPath:filePath,
      fetchDiff:async p=>{
        if(!p&&!relChanges.length&&view?.diff)return{diff:view.diff,branch:rel?.branch||null};
        const res=await api(`/api/sessions/${encodeURIComponent(session.id)}/git-diff${p?`?path=${encodeURIComponent(p)}`:''}`);
        if(!res?.diff&&!p&&view?.diff)return{diff:view.diff,branch:res?.branch||rel?.branch||null};
        return res;
      }
    });
  };
  if($('fileList')){
    syncHtml($('fileList'), displayChanges.length ? displayChanges.map(change => {
      const st=String(change.status||'M');
      const stCls=st==='??'||st==='A'?' is-new':st==='D'?' is-del':'';
      const stats=(change.additions||change.deletions)?`<span class="file-entry-stats">${change.additions?`<span class="diff-add">+${numFmt.format(change.additions)}</span>`:''}${change.deletions?`<span class="diff-del">-${numFmt.format(change.deletions)}</span>`:''}</span>`:'';
      return `<button type="button" class="file-entry-btn" data-codex-diff-file="${escapeHtml(change.path)}"><span class="file-entry-status${stCls}">${escapeHtml(st)}</span><span class="file-entry-path"><bdi>${escapeHtml(change.path)}</bdi></span>${stats}</button>`;
    }).join('') : '<div class="muted">尚未收到文件变更</div>');
    $('fileList').querySelectorAll('[data-codex-diff-file]').forEach(btn=>{btn.onclick=()=>openCodexDiff(btn.dataset.codexDiffFile);});
  }
  if($('diffBtn')){
    $('diffBtn').disabled = !session || (!view?.diff && displayChanges.length===0);
    $('diffBtn').onclick = () => openCodexDiff(null);
  }
  renderCodexRelationsPanel(session);
  if(session&&!state.accessRequired&&(!codexRelationsCache.has(session.id)||(isInspectorOpen()&&!codexRelationsCache.get(session.id)?.gitLoaded)))void loadCodexRelations(session,{includeGit:isInspectorOpen()});
}

function usageDate(seconds) {
  return seconds > 0 ? new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(seconds*1000)) : '暂未提供';
}
function renderHistoricalUsage(history,meta={}) {
  return renderT3HistoryUsageHtml(history,{...meta,breakdownTab:state.historyUsageBreakdownTab || 'model'});
}
function selectedUsagePeriod() {const {preset,start,end}=state.historyUsageFilter;return usagePeriod(preset,start,end);}
async function refreshHistoricalRange(id=activeSession()?.deviceId || state.selectedDeviceId,force=false) {
  if(!id || id!==(activeSession()?.deviceId || state.selectedDeviceId) || $('historyUsageModal').classList.contains('hidden'))return;
  const {range}=selectedUsagePeriod();if(!range)return;
  const key=usageRangeKey(id,range),cached=historicalRangeUsages.get(key),version=state.historicalUsages.get(id)?.updatedAt || 0;
  if(historyRangeLoads.has(key) || !force && cached?.status==='ready' && cached.updatedAt>=version)return;
  historyRangeLoads.add(key);renderUsage();
  let failed=false;
  try{
    const result=await api(`/api/devices/${encodeURIComponent(id)}/history-usage?from=${range.from}&to=${range.to}&tzOffset=${new Date().getTimezoneOffset()}`,{method:'POST',body:'{}',timeoutMs:15000,timeoutMessage:'历史统计超时，请稍后重试。'});
    if(result.usage && usageRangeKey(id,result.usage.range)!==key)throw new Error('后台暂未支持时间筛选，请更新 Relay 后台。');
    if(result.usage){historicalRangeUsages.delete(key);historicalRangeUsages.set(key,result.usage);if(result.usage.status==='ready')persistHistoricalRangeCache();}
  }catch(error){failed=true;historicalRangeUsages.set(key,{...cached,status:'error',range,error:error.message});}
  finally{
    historyRangeLoads.delete(key);
    while(historicalRangeUsages.size>32)historicalRangeUsages.delete(historicalRangeUsages.keys().next().value);
    renderUsage();
    // A newer scan may have finished while this query was in flight.
    const latest=state.historicalUsages.get(id)?.updatedAt || 0;
    if(!failed && latest>version && (historicalRangeUsages.get(key)?.updatedAt || 0)<latest)refreshHistoricalRange(id);
  }
}
function selectHistoricalPreset() {
  const preset=$('historyUsagePreset').value;
  $('historyUsageCustom').hidden=preset!=='custom';$('historyUsageRangeError').textContent='';
  if(preset==='custom')return;
  state.historyUsageFilter.preset=preset;renderUsage();
  if(preset==='all'){
    const devId=activeSession()?.deviceId || state.selectedDeviceId;
    if(!state.historicalUsages.get(devId)?.series)void refreshHistoricalUsage(devId);
    return;
  }
  refreshHistoricalRange();
}
function applyHistoricalDates(event) {
  event.preventDefault();
  const start=$('historyUsageStart').value,end=$('historyUsageEnd').value;
  try{usagePeriod('custom',start,end);}
  catch(error){$('historyUsageRangeError').textContent=error.message;return;}
  state.historyUsageFilter={preset:'custom',start,end};$('historyUsageRangeError').textContent='';renderUsage();refreshHistoricalRange();
}
async function refreshHistoryPanel() {await refreshHistoricalUsage(undefined,{force:true});await refreshHistoricalRange(undefined,true);}
async function refreshHistoricalUsage(id=activeSession()?.deviceId || state.selectedDeviceId,{force=false}={}) {
  if(!id || historyUsageLoads.has(id))return;
  historyUsageLoads.add(id);
  renderUsage();
  try{const result=await api(`/api/devices/${encodeURIComponent(id)}/history-usage${force?'?force=1':''}`,{method:'POST',body:'{}'});if(result.usage)state.historicalUsages.set(id,result.usage);}
  catch(error){state.historicalUsages.set(id,{...state.historicalUsages.get(id),status:'error',error:error.message});}
  finally{historyUsageLoads.delete(id);renderUsage();}
}
function renderUsage() {
  const session = activeSession(); const id=session?.deviceId || state.selectedDeviceId;
  const usage = state.usages.get(id); const context = session?.tokenUsage;
  const percent = context?.usedPercent == null ? null : Math.round(context.usedPercent);
  const ringPct=percent==null?0:Math.max(0,Math.min(100,percent));
  const ringStroke=(ringPct/100*44).toFixed(1);
  syncHtml($('composerActivity'),`<svg class="ctx-ring" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle class="ctx-ring-bg" cx="10" cy="10" r="7" fill="none" stroke-width="2.2"/><circle class="ctx-ring-fg" cx="10" cy="10" r="7" fill="none" stroke-width="2.2" stroke-dasharray="${ringStroke} 44" stroke-linecap="round" transform="rotate(-90 10 10)"/></svg><span class="usage-context-label sr-only">上下文 ${percent == null ? '—' : percent+'%'}</span>`);
  $('composerActivity').title = `上下文 ${percent == null ? '暂未提供' : percent+'%'} · 点击查看额度与用量`;
  $('composerActivity').ariaLabel=`上下文${percent == null ? '用量暂未提供' : '已使用 '+percent+'%'}，查看用量详情`;
  const buckets = usage?.buckets || [];
  const main = buckets.find(bucket=>bucket.id === 'codex') || buckets[0];
  const summary = (main?.windows || []).filter(window=>[300,10080].includes(window.minutes) && window.remainingPercent != null)
    .map(window=>`${window.minutes === 300 ? '5 小时' : '周'}剩余 ${Math.round(window.remainingPercent)}%`).join(' · ');
  const history=state.historicalUsages.get(id),measured=tokenRates.observe(session);
  const sampled=history?.models?.find(model=>model.model===session?.nativeModel?.toLowerCase())?.averageTokensPerSecond;
  const rate=measured ?? sampled;
  const speedLabel=measured!=null?'任务均速':'历史均速';
  const quotaText=summary ? `额度余量 · ${summary.replace('5 小时','5h').replaceAll('剩余 ','')}` : usage?.refreshing ? '额度更新中…' : '额度';
  $('usageQuotaSummary').textContent=quotaText;
  $('usageTokenSummary').textContent=`累计 ${history?.totalTokens!=null ? compactTokens(history.totalTokens)+' token' : history?.status==='indexing' ? '统计中…' : '—'}`;
  $('usageSpeedSummary').textContent=rate!=null ? `${speedLabel} ≈${rate.toFixed(1)} token/s` : '任务均速 —';
  $('usageSpeedSummary').ariaLabel=`${$('usageSpeedSummary').textContent}，查看速度说明`;
  $('usageSpeedSummary').title=`${measured!=null ? '当前回合最近两次用量报告之间的任务均速' : '当前模型历史采样均速，并非当前运行速度'}；包含思考、工具执行、重试和等待，并非模型连续生成时的 token/s。点击查看说明。`;
  $('usageOpenBtn').title='查看额度余量、重置时间和当前上下文用量';
  const period=selectedUsagePeriod(),rangeKey=usageRangeKey(id,period.range);
  const isHistoryLoading=historyUsageLoads.has(id) || historyRangeLoads.has(rangeKey);
  const refreshHistoryBtn=$('refreshHistoryUsageBtn');
  if(refreshHistoryBtn){refreshHistoryBtn.disabled=isHistoryLoading;refreshHistoryBtn.classList?.toggle?.('is-spinning',isHistoryLoading);}
  const deviceLabel=device(id)?.name || id || '当前电脑';
  const deviceCrumb=$('historyUsageDeviceName');if(deviceCrumb)deviceCrumb.textContent=deviceLabel;
  const periodSpan=$('historyUsagePeriodSpan');if(periodSpan)periodSpan.textContent=period.label || '';
  const presetBtns=document.querySelectorAll?.('[data-usage-preset]');
  if(presetBtns){
    for(const btn of presetBtns){
      const active=btn.dataset?.usagePreset===state.historyUsageFilter.preset;
      btn.classList?.toggle?.('is-active',active);
      btn.setAttribute?.('aria-pressed',String(active));
    }
  }
  if(!$('historyUsageModal').classList.contains('hidden')){
    const filtered=period.range ? historicalRangeUsages.get(rangeKey) : history;
    const data=filtered ? {...filtered,unreadableFiles:history?.unreadableFiles} : period.range ? {status:history?.status==='error' ? 'error' : 'indexing',error:history?.error,files:history?.files,scannedFiles:history?.scannedFiles} : null;
    const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    syncHtml($('historyUsageContent'),renderHistoricalUsage(data,{deviceName:deviceLabel,periodLabel:period.label,timeZone:zone,isLoadingRange:historyRangeLoads.has(rangeKey)}));
  }
  if ($('usageModal').classList.contains('hidden')) return;
  const numbers = value=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(value);
  const quotaRow = window=>`<div class="usage-quota"><div class="usage-quota-head"><strong>${quotaWindowName(window.minutes)}</strong><span>${window.remainingPercent == null ? '暂未提供' : `剩余 ${numbers(window.remainingPercent)}%`}</span></div>${window.remainingPercent == null ? '' : `<progress max="100" value="${window.remainingPercent}" aria-label="${quotaWindowName(window.minutes)}剩余 ${numbers(window.remainingPercent)}%"></progress>`}<small>下次重置：${usageDate(window.resetsAt)}</small></div>`;
  const quota = buckets.length ? buckets.map(bucket=>{
    const windows = [...bucket.windows];
    windows.sort((a,b)=>(a.minutes || Infinity)-(b.minutes || Infinity));
    const balance=Number(bucket.credits?.balance);
    const credits=bucket.credits ? `<p class="usage-credits">积分余额：${bucket.credits.unlimited ? '不限量' : bucket.credits.balance != null && Number.isFinite(balance) ? numbers(balance) : '暂未提供'}</p>` : '';
    return `<section class="usage-bucket">${buckets.length > 1 ? `<h3>${escapeHtml(bucket.name)}</h3>` : ''}${windows.map(quotaRow).join('')}${credits}</section>`;
  }).join('') : `<p class="muted">${usage?.error ? '暂时无法读取额度，可刷新重试。' : usage ? '当前账号暂未提供额度。' : device(id)?.online ? '正在读取 Codex 额度…' : '等待执行设备连接后读取额度。'}</p>`;
  const details = context ? `<p><strong>${percent == null ? '百分比暂未提供' : `约 ${percent}% 已使用`}</strong></p><p>${numbers(context.usedTokens)} / ${context.windowTokens == null ? '窗口大小暂未提供' : numbers(context.windowTokens)} tokens</p>${percent == null ? '' : `<progress max="100" value="${context.usedPercent}" aria-label="上下文已使用 ${percent}%"></progress>`}<small>根据 Codex 最近一次模型调用的 token 用量。${context.updatedAt ? `更新于 ${usageDate(context.updatedAt/1000)}。` : ''}压缩后随新用量更新。</small>` : '<p class="muted">当前对话暂未提供上下文用量。</p>';
  const lr=session?.limitRecovery;
  const arEnabled=Boolean(state.limitRecoverySettings?.autoResume);
  const futureWindows=(main?.windows||[]).filter(w=>[300,10080].includes(w.minutes)&&w.resetsAt&&w.resetsAt*1000>Date.now());
  let sessionAr='';
  if(session){
    if(lr?.autoResume&&lr.status==='armed'){
      sessionAr=`<div class="usage-ar-session"><span>当前对话已预约 <strong>${escapeHtml(usageDate(lr.resetAt/1000))}</strong> 自动继续</span><button type="button" class="btn" data-usage-lr-cancel="true">取消预约</button></div>`;
    }else if(futureWindows.length){
      sessionAr=`<div class="usage-ar-session"><span class="muted">预约当前对话自动继续：</span><div class="usage-ar-btns">${futureWindows.map(w=>`<button type="button" class="btn" data-usage-lr-window="${w.minutes}">${w.minutes===300?'5h 重置后继续':'周额度重置后继续'}</button>`).join('')}</div></div>`;
    }
  }
  const autoSection=`<section class="usage-auto-resume"><h3>额度重置后自动继续</h3><label class="usage-ar-toggle"><input type="checkbox" id="usageAutoResumeGlobal"${arEnabled?' checked':''}><span>遇到额度上限时默认在重置后自动继续</span></label><small class="muted">参考 T3 Code 机制：服务端持久化重置时间，到达重置点后自动继续（最多重试 3 次）。</small>${sessionAr}</section>`;
  syncHtml($('usageContent'), `<p class="muted">${escapeHtml(device(id)?.name || id)} · 同一账号的额度由所有任务共用</p>${quota}${usage?.updatedAt ? `<p class="muted usage-updated">额度更新于 ${usageDate(usage.updatedAt/1000)}${usage.error && buckets.length ? ' · 本次刷新失败，保留上次数据' : ''}（本设备时间）</p>` : ''}<section class="usage-context"><h3>速度与当前上下文</h3><p>${rate!=null ? `${measured!=null ? '任务区间均速' : '当前模型历史采样均速'}：约 ${rate.toFixed(1)} token/s` : '任务均速：暂未取得可比较的两次用量报告。'}</p><small>新增输出 token ÷ 两次用量报告间的时间；包含思考、工具执行、重试和等待，并非逐 token 解码速度。</small><p>模型生成速率：当前接口未提供，无法由任务均速推算。</p>${details}</section>${autoSection}`);
}
function openUsage() {
  closeComposerPopovers();$('historyUsageModal').classList.add('hidden');$('usageModal').classList.remove('hidden');renderUsage();refreshUsage();
}
function openHistoryUsage() {
  closeComposerPopovers();$('usageModal').classList.add('hidden');$('historyUsageModal').classList.remove('hidden');renderUsage();refreshHistoricalUsage();refreshHistoricalRange();
}
async function refreshUsage() {
  const id=activeSession()?.deviceId || state.selectedDeviceId;
  $('refreshUsageBtn').disabled=true;$('usageError').textContent='';
  try { const result=await api(`/api/devices/${encodeURIComponent(id)}/usage`,{method:'POST',body:'{}'});if(result.usage)state.usages.set(id,result.usage);renderUsage(); }
  catch(error){$('usageError').textContent=error.message;}
  finally{$('refreshUsageBtn').disabled=false;}
}
function render() {
  renderUsage();
  try { if (state.activeSessionId && !state.restoreSessionId) safeStorageSet('codex-relay-active-session', state.activeSessionId); } catch { /* optional preference */ }
  renderDevices(); renderSessions();
  const session = activeSession(); const view = session ? viewFor(session) : null;
  const draftNew = !session ? state.draftNewThread : null;
  if(session){state.deviceSessions[session.deviceId]=session.id;try{safeStorageSet('codex-relay-device-sessions',JSON.stringify(state.deviceSessions));}catch{}}
  $('sessionTitle').textContent = session?.title || (draftNew ? '新对话' : '选择或新建任务');
  const activeDev=device(session?.deviceId || draftNew?.deviceId || state.selectedDeviceId);
  const isRemoteActive=Boolean(activeDev?.kind==='remote' && (typeof activeSidebarDevices==='function'?activeSidebarDevices(state.devices):state.devices).length>1);
  const baseRepoName = session?.projectName || draftNew?.projectName || 'Codex';
  $('repoName').textContent = isRemoteActive ? `[${activeDev.name}] ${baseRepoName}` : baseRepoName;
  if($('repoName'))$('repoName').title = isRemoteActive ? `${activeDev.name} · ${baseRepoName}` : baseRepoName;
  const topProjectName = session?.projectName || draftNew?.projectName || '';
  if($('repoBadge'))$('repoBadge').innerHTML=topProjectName?projectBadgeHtml(topProjectName,'topbar-badge'):'';
  const indicator=draftNew?{kind:'idle',label:'草稿'}:sessionIndicator(session || {});
  $('sessionRuntime').classList.toggle('hidden',!session);
  const preview=state.restoringPreview || session?.cachedPreview;
  syncHtml($('sessionRuntimeStatus'),`<i class="session-indicator ${preview?'idle':indicator.kind}" aria-hidden="true"></i><span>${escapeHtml(preview?'上次保存的文字 · 状态待核对':indicator.label)}</span>`);
  $('sessionRuntimeModel').textContent='Codex 当前：'+codexSettingsLabel(session || {},state.catalogs.get(session?.deviceId || draftNew?.deviceId));
  renderTimeline(view || { timeline:[] }, session); renderInspector(session, view || {});
  const selected = device(session?.deviceId || draftNew?.deviceId || state.selectedDeviceId); const offline = !selected?.online; const label = preview ? '状态待核对' : offline ? '执行电脑未连接' : draftNew ? '草稿' : statusLabel(session?.status || 'ready'); const pill = $('statusPill'); pill.className = `status-pill ${preview?'waiting':offline ? 'offline' : draftNew ? '' : session?.status === 'waiting_approval' ? 'waiting' : ['done','synced'].includes(session?.status) ? session.status : session?.status === 'failed' ? 'failed' : ''}`; syncHtml(pill, `<i class="${offline ? 'dot offline' : 'session-indicator '+indicator.kind}" aria-hidden="true"></i><span>${label}</span>`);
  $('interruptBtn').disabled = preview || !turnControls(session,!offline).interrupt;
  if ($('handoffToT3Btn')) $('handoffToT3Btn').hidden = !session || Boolean(session.cachedPreview);
  if (view?.approval) renderApproval(view.approval, view.approvals?.size || 1); else { approvalOverflowOpenKey = null; syncHtml($('approvalSlot'), ''); }
  renderLimitRecoveryBanner(session);
  renderComposer();
  maybeMarkSessionRead();
  focusAttentionRequest();
}

function scheduleRender({timelineOnly=false}={}) {
  fullRenderPending ||= !timelineOnly;
  if (renderTimer !== null) return;
  renderTimer = window.setTimeout(() => {
    renderTimer = null;
    const full = fullRenderPending;
    fullRenderPending = false;
    if (full) render();
    else {
      const session = activeSession();
      if (session) renderTimeline(viewFor(session), session);
    }
  }, 60);
}

function approvalShortPath(rawPath) {
  const s = String(rawPath || '').trim();
  if (!s) return '';
  const parts = s.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length <= 2) return s;
  return '…/' + parts.slice(-2).join('/');
}

function formatApprovalCommand(raw) {
  if (Array.isArray(raw)) {
    const joined = raw.map(String).join(' ');
    return unwrapShellCommand(joined) || joined;
  }
  const text = String(raw || '').trim();
  return text ? (unwrapShellCommand(text) || text) : '';
}

function formatApprovalEntries(entries) {
  const grouped = { write: [], read: [], deny: [] };
  for (const entry of entries || []) {
    if (!entry) continue;
    const mode = entry.access === 'write' ? 'write' : entry.access === 'deny' ? 'deny' : 'read';
    const target = entry.path?.type === 'path' ? entry.path.path
      : entry.path?.type === 'special' ? (entry.path.value?.kind || 'special')
      : typeof entry.path === 'string' ? entry.path : JSON.stringify(entry.path || entry);
    if (target) grouped[mode].push(String(target));
  }
  return grouped;
}

function buildApprovalKvRows(rows) {
  const clean = rows.filter(row => row && row.value);
  if (!clean.length) return '';
  return `<dl class="t3-approval-kv">${clean.map(row => `<div class="t3-approval-kv-row"><dt>${escapeHtml(row.label)}</dt><dd${row.mono ? ' class="is-mono"' : ''}${row.title ? ` title="${escapeHtml(row.title)}"` : ''}>${row.html || escapeHtml(row.value)}</dd></div>`).join('')}</dl>`;
}

function formatApprovalContent(request) {
  const params = request.params || {};
  const method = request.method || '';
  const isElicitation = method === 'mcpServer/elicitation/request';
  const isPermissions = method === 'item/permissions/requestApproval';
  const isFileChange = method === 'item/fileChange/requestApproval';
  const hasCommand = Boolean(Array.isArray(params.command) ? params.command.length : String(params.command || '').trim());
  const netHost = params.networkApprovalContext?.host || '';

  let title = '需要你的审批';
  let subtitle = '';
  let subtitleTitle = '';
  let detailHtml = '';
  let reasonText = params.reason || '';

  if (isElicitation) {
    title = '应用信息确认';
    subtitle = params.serverName || '';
    const parts = [];
    if (params.message) parts.push(`<p class="t3-approval-prose">${escapeHtml(params.message)}</p>`);
    if (params.mode === 'url' && /^https?:\/\//i.test(params.url || '')) {
      parts.push(`<a class="t3-approval-link-btn" href="${escapeHtml(params.url)}" target="_blank" rel="noopener noreferrer">打开授权页面 ↗</a>`);
    } else if (params.mode !== 'url') {
      const reqKey = request.key || String(request.id);
      const draftVal = approvalFormDrafts.get(reqKey) || '';
      if (params.requestedSchema) {
        parts.push(`<details class="t3-approval-disclosure"><summary>查看表单字段定义</summary><pre class="t3-approval-pre">${escapeHtml(JSON.stringify(params.requestedSchema, null, 2))}</pre></details>`);
      }
      parts.push(`<textarea class="t3-approval-textarea" data-approval-content aria-label="表单 JSON 回答" placeholder="填写 JSON 对象，例如 {&quot;name&quot;:&quot;值&quot;}">${escapeHtml(draftVal)}</textarea>`);
    }
    detailHtml = parts.join('');
    reasonText = params.message ? params.reason || '' : reasonText;
  } else if (isPermissions) {
    title = '权限请求审批';
    subtitle = params.appName || (params.cwd ? approvalShortPath(params.cwd) : '');
    subtitleTitle = params.cwd || '';
    const perms = params.permissions && typeof params.permissions === 'object' ? params.permissions : {};
    const kvRows = [];
    const fsPerms = perms.fileSystem || perms.file_system;
    if (fsPerms && typeof fsPerms === 'object') {
      const reads = Array.isArray(fsPerms.read) ? [...fsPerms.read] : [];
      const writes = Array.isArray(fsPerms.write) ? [...fsPerms.write] : [];
      const denies = [];
      if (Array.isArray(fsPerms.entries)) {
        const grouped = formatApprovalEntries(fsPerms.entries);
        reads.push(...grouped.read);
        writes.push(...grouped.write);
        denies.push(...grouped.deny);
      }
      if (writes.length) kvRows.push({ label: '写入路径', value: writes.join('\n'), mono: true });
      if (reads.length) kvRows.push({ label: '读取路径', value: reads.join('\n'), mono: true });
      if (denies.length) kvRows.push({ label: '禁止路径', value: denies.join('\n'), mono: true });
    }
    if (perms.network && typeof perms.network === 'object' && Object.hasOwn(perms.network, 'enabled')) {
      kvRows.push({ label: '网络访问', value: perms.network.enabled ? '允许网络访问' : '禁止网络访问' });
    }
    const extraKeys = Object.keys(perms).filter(k => !['fileSystem', 'file_system', 'network'].includes(k));
    const parts = [];
    if (kvRows.length) parts.push(buildApprovalKvRows(kvRows));
    if (extraKeys.length || !kvRows.length) {
      const payload = extraKeys.length ? Object.fromEntries(extraKeys.map(k => [k, perms[k]])) : perms;
      if (payload && Object.keys(payload).length) {
        parts.push(`<details class="t3-approval-disclosure"${kvRows.length ? '' : ' open'}><summary>查看权限详情</summary><pre class="t3-approval-pre">${escapeHtml(JSON.stringify(payload, null, 2))}</pre></details>`);
      }
    }
    detailHtml = parts.join('');
  } else if (isFileChange) {
    title = '文件修改审批';
    subtitle = params.grantRoot ? approvalShortPath(params.grantRoot) : '';
    subtitleTitle = params.grantRoot || '';
    const rawChanges = params.changes;
    const items = [];
    const diffs = [];
    if (rawChanges && typeof rawChanges === 'object') {
      const entries = Array.isArray(rawChanges)
        ? rawChanges.map(item => [item.path || item.filePath || '', item])
        : Object.entries(rawChanges);
      for (const [filePath, info] of entries) {
        if (!filePath && !info) continue;
        const kind = info?.type || info?.kind || 'update';
        const badge = kind === 'add' || kind === 'create' ? { text: '新增', cls: 'is-add' }
          : kind === 'delete' || kind === 'remove' ? { text: '删除', cls: 'is-del' }
          : { text: '修改', cls: 'is-mod' };
        const label = info?.move_path ? `${filePath} → ${info.move_path}` : filePath;
        items.push(`<li class="t3-approval-file-row"><span class="t3-approval-file-badge ${badge.cls}">${badge.text}</span><code class="t3-approval-file-path" title="${escapeHtml(label)}">${escapeHtml(label)}</code></li>`);
        if (info?.unified_diff || info?.diff || info?.content) {
          diffs.push(`--- ${filePath}\n${info.unified_diff || info.diff || info.content}`);
        }
      }
    }
    const parts = [];
    if (items.length) parts.push(`<ul class="t3-approval-files">${items.join('')}</ul>`);
    if (params.grantRoot && !items.length) {
      parts.push(buildApprovalKvRows([{ label: '授权目录', value: params.grantRoot, mono: true }]));
    }
    if (diffs.length) {
      parts.push(`<details class="t3-approval-disclosure"><summary>查看变更差异（${diffs.length}）</summary><pre class="t3-approval-pre">${escapeHtml(diffs.join('\n\n'))}</pre></details>`);
    }
    if (!parts.length) parts.push(`<p class="t3-approval-prose">Codex 请求修改工作区文件。</p>`);
    detailHtml = parts.join('');
  } else if (netHost && !hasCommand) {
    title = '网络访问审批';
    const kvRows = [
      { label: '目标主机', value: netHost, mono: true },
      params.networkApprovalContext?.protocol ? { label: '协议', value: String(params.networkApprovalContext.protocol).toUpperCase() } : null
    ];
    if (Array.isArray(params.proposedNetworkPolicyAmendments) && params.proposedNetworkPolicyAmendments.length) {
      kvRows.push({
        label: '建议规则',
        value: params.proposedNetworkPolicyAmendments.map(a => `${a.action === 'deny' ? '拒绝' : '允许'} ${a.host}`).join('，')
      });
    }
    detailHtml = buildApprovalKvRows(kvRows);
  } else {
    title = '命令执行审批';
    subtitle = params.cwd ? approvalShortPath(params.cwd) : '';
    subtitleTitle = params.cwd || '';
    const cmdText = formatApprovalCommand(params.command);
    const parts = [];
    if (cmdText) {
      parts.push(`<code class="t3-approval-code" data-approval-detail="command" tabindex="0">${escapeHtml(cmdText)}</code>`);
      parts.push(`<span class="t3-approval-clip-hint hidden" data-approval-clip-hint>滚动查看完整命令</span>`);
    }
    const extraRows = [];
    if (netHost) extraRows.push({ label: '网络主机', value: netHost, mono: true });
    if (params.additionalPermissions?.network && Object.hasOwn(params.additionalPermissions.network, 'enabled')) {
      extraRows.push({ label: '附带网络', value: params.additionalPermissions.network.enabled ? '允许网络访问' : '禁止网络访问' });
    }
    const addFs = params.additionalPermissions?.fileSystem || params.additionalPermissions?.file_system;
    if (addFs?.write?.length) extraRows.push({ label: '附带写入', value: addFs.write.join('\n'), mono: true });
    if (addFs?.read?.length) extraRows.push({ label: '附带读取', value: addFs.read.join('\n'), mono: true });
    if (Array.isArray(params.proposedNetworkPolicyAmendments) && params.proposedNetworkPolicyAmendments.length) {
      extraRows.push({
        label: '建议规则',
        value: params.proposedNetworkPolicyAmendments.map(a => `${a.action === 'deny' ? '拒绝' : '允许'} ${a.host}`).join('，')
      });
    }
    if (extraRows.length) parts.push(buildApprovalKvRows(extraRows));
    detailHtml = parts.join('');
  }

  return { title, subtitle, subtitleTitle, detailHtml, reasonText, isElicitation };
}

function renderApproval(request, totalCount = 1) {
  const slot = $('approvalSlot');
  if (!slot) return;
  const reqKey = request.key || String(request.id);
  const { title, subtitle, subtitleTitle, detailHtml, reasonText, isElicitation } = formatApprovalContent(request);
  const labels = {
    accept: isElicitation ? '提交' : '批准',
    acceptForSession: '本次会话始终允许',
    decline: '拒绝',
    cancel: '取消并中断'
  };
  const choices = approvalChoices(request);
  const inlineChoices = ['decline', 'accept'].filter(decision => choices.includes(decision));
  const extraChoices = choices.filter(decision => decision !== 'decline' && decision !== 'accept');
  const overflowOpen = approvalOverflowOpenKey === reqKey && extraChoices.length > 0 && !request.submitting;
  const disabledAttr = request.submitting ? ' disabled' : '';

  const subtitleHtml = subtitle ? `<span class="t3-approval-subtitle"${subtitleTitle ? ` title="${escapeHtml(subtitleTitle)}"` : ''}>${escapeHtml(subtitle)}</span>` : '';
  const metaHtml = request.submitting
    ? `<span class="t3-approval-status"><i class="t3-approval-spinner" aria-hidden="true"></i>正在提交…</span>`
    : (totalCount > 1 ? `<span class="t3-approval-counter">待处理 1 / ${totalCount}</span>` : '');

  const inlineButtonsHtml = inlineChoices.map(decision => {
    const cls = decision === 'accept' ? 't3-approval-btn t3-approval-btn-primary' : 't3-approval-btn t3-approval-btn-outline t3-approval-btn-decline';
    return `<button type="button" class="${cls}" data-approval="${decision}"${disabledAttr}>${labels[decision]}</button>`;
  }).join('');

  const overflowHtml = extraChoices.length ? `<div class="t3-approval-more-wrap"><button type="button" class="t3-approval-btn t3-approval-more-btn" data-approval-more aria-haspopup="menu" aria-expanded="${overflowOpen}" aria-label="更多审批选项" title="更多审批选项"${disabledAttr}>${T3_APPROVAL_MORE_SVG}</button><div class="t3-approval-more-menu${overflowOpen ? '' : ' hidden'}" role="menu">${extraChoices.map(decision => `<button type="button" role="menuitem" class="t3-approval-more-item${decision === 'cancel' ? ' is-danger' : ''}" data-approval="${decision}"${disabledAttr}>${labels[decision]}</button>`).join('')}</div></div>` : '';

  syncHtml(slot, `<section class="t3-approval-card" role="group" aria-label="${escapeHtml(title)}" data-node-key="approval-${escapeHtml(reqKey)}"><div class="t3-approval-head"><div class="t3-approval-title-wrap"><span class="t3-approval-icon" aria-hidden="true">${T3_APPROVAL_ICON_SVG}</span><span class="t3-approval-title">${escapeHtml(request.submitting ? '正在提交审批…' : title)}</span>${subtitleHtml}</div>${metaHtml}</div>${detailHtml ? `<div class="t3-approval-detail">${detailHtml}</div>` : ''}${reasonText ? `<p class="t3-approval-reason">${escapeHtml(reasonText)}</p>` : ''}${request.error ? `<p class="t3-approval-error" role="alert">${escapeHtml(request.error)}</p>` : ''}<div class="t3-approval-actions">${inlineButtonsHtml}${overflowHtml}</div></section>`);

  const codeEl = slot.querySelector('.t3-approval-code');
  const clipHint = slot.querySelector('[data-approval-clip-hint]');
  if (codeEl && clipHint) {
    const checkClip = () => clipHint.classList.toggle('hidden', !(codeEl.scrollHeight > codeEl.clientHeight + 2));
    checkClip();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(checkClip);
  }
  const textarea = slot.querySelector('[data-approval-content]');
  if (textarea) {
    textarea.addEventListener('input', () => { approvalFormDrafts.set(reqKey, textarea.value); });
  }
  const moreBtn = slot.querySelector('[data-approval-more]');
  const moreMenu = slot.querySelector('.t3-approval-more-menu');
  if (moreBtn && moreMenu) {
    moreBtn.onclick = event => {
      event.stopPropagation();
      const willOpen = moreMenu.classList.contains('hidden');
      approvalOverflowOpenKey = willOpen ? reqKey : null;
      moreMenu.classList.toggle('hidden', !willOpen);
      moreBtn.setAttribute('aria-expanded', String(willOpen));
    };
  }
  slot.querySelectorAll('[data-approval]').forEach(button => button.onclick = async () => {
    const buttons = slot.querySelectorAll('[data-approval],[data-approval-more]');
    approvalOverflowOpenKey = null;
    moreMenu?.classList.add('hidden');
    moreBtn?.setAttribute('aria-expanded', 'false');
    let content;
    if (isElicitation && button.dataset.approval === 'accept' && textarea) {
      try {
        content = JSON.parse(textarea.value);
      } catch {
        let errEl = slot.querySelector('.t3-approval-error');
        if (!errEl && typeof document !== 'undefined') {
          errEl = document.createElement('p');
          errEl.className = 't3-approval-error';
          errEl.setAttribute('role', 'alert');
          slot.querySelector('.t3-approval-card')?.insertBefore(errEl, slot.querySelector('.t3-approval-actions'));
        }
        if (errEl) errEl.textContent = '表单内容不是有效的 JSON 对象，请检查后重试。';
        textarea.focus?.();
        return;
      }
    }
    buttons.forEach(item => item.disabled = true);
    try {
      await api(`/api/approvals/${encodeURIComponent(reqKey)}`, { method: 'POST', body: JSON.stringify({ sessionId: request.sessionId, decision: button.dataset.approval, content }) });
      approvalFormDrafts.delete(reqKey);
    } catch (error) {
      if ($('composeError')) $('composeError').textContent = error.message;
      buttons.forEach(item => item.disabled = false);
    }
  });
}

function showDiff(diff) { const win = window.open('', '_blank', 'noopener,noreferrer'); if (win) win.document.write(`<pre style="white-space:pre-wrap;background:#0b1016;color:#e8eef6;padding:24px;font:13px/1.6 ui-monospace,monospace">${escapeHtml(diff)}</pre>`); }
async function requestCatalog(deviceId) {
  if (!deviceId || state.catalogLoads.has(deviceId) || state.catalogs.has(deviceId)) return;
  state.catalogLoads.add(deviceId);
  try { const catalog = await api(`/api/devices/${encodeURIComponent(deviceId)}/catalog`); if (!catalog.pending) state.catalogs.set(deviceId, catalog); }
  catch (error) { $('composeError').textContent = error.message; }
  finally { state.catalogLoads.delete(deviceId); renderComposer(); }
}
function settingsKey() { return state.activeSessionId || (state.draftNewThread ? '$draft-new-thread' : `device:${state.selectedDeviceId}`); }
function choicesFor(id=state.activeSessionId) {
  const session = state.sessions.find(session=>session.id===id);
  return sessionChoices(session, state.sessionsChoices[id || settingsKey()] || {});
}
function renderSelectors(prefix, deviceId, choices) {
  const catalog = state.catalogs.get(deviceId);
  const models = selectableModels(catalog || {});
  const modelSelect = $(prefix ? prefix + 'ModelSelect' : 'modelSelect'); const effortSelect = $(prefix ? prefix + 'EffortSelect' : 'effortSelect'); const permissionSelect = $(prefix ? prefix + 'PermissionSelect' : 'permissionSelect');
  const inheritedModel = prefix ? preferredModel(catalog)?.model : activeSession()?.nativeModel || activeSession()?.model || catalog?.defaultModel;
  const defaultName = ((catalog?.models || []).find(model => model.model === inheritedModel) || preferredModel(catalog))?.displayName;
  const modelValue = choices.model || '';
  const model = models.find(item => item.model === modelValue);
  const unknown = modelValue && !model ? `<option value="${escapeHtml(modelValue)}" disabled>${escapeHtml(modelValue)}（不可选）</option>` : '';
  syncHtml(modelSelect, `<option value="">${catalog ? `${prefix ? '默认模型' : '沿用当前模型'}${defaultName ? ' · ' + escapeHtml(defaultName) : ''}` : '正在读取模型…'}</option>` + unknown + models.map(item => `<option value="${escapeHtml(item.model)}">${escapeHtml(item.displayName || item.model)}</option>`).join(''));
  modelSelect.value = modelValue; modelSelect.disabled = !catalog;
  syncHtml(effortSelect, '<option value="">默认强度</option>' + (model?.supportedReasoningEfforts || []).map(item => `<option value="${escapeHtml(item.reasoningEffort)}">${escapeHtml(effortLabels[item.reasoningEffort] || item.reasoningEffort)}</option>`).join(''));
  effortSelect.value = choices.effort || ''; effortSelect.disabled = !model;
  syncHtml(permissionSelect, `<option value="">${prefix ? '请选择新对话权限' : '沿用当前权限'}</option>` + (catalog?.permissions || []).map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`).join(''));
  permissionSelect.value = choices.permission || ''; permissionSelect.disabled = !catalog;
}
function formatCountdownZh(targetMs,nowMs=Date.now()){
  const diff=Number(targetMs)-nowMs;
  if(!Number.isFinite(diff)||diff<=0)return '即将重置';
  const totalMin=Math.ceil(diff/60_000);
  if(totalMin<60)return `约 ${totalMin} 分钟后`;
  const hours=Math.floor(totalMin/60),mins=totalMin%60;
  if(hours<48)return mins?`约 ${hours} 小时 ${mins} 分钟后`:`约 ${hours} 小时后`;
  const days=Math.floor(hours/24),rem=hours%24;
  return rem?`约 ${days} 天 ${rem} 小时后`:`约 ${days} 天后`;
}
function renderLimitRecoveryBanner(session=activeSession()){
  const el=$('codexLimitBanner');if(!el)return;
  const lr=session?.limitRecovery;
  if(!session||!lr||(lr.status==='resuming'&&session.status==='running')){el.classList?.add?.('hidden');return;}
  const armed=Boolean(lr.autoResume&&lr.status==='armed');
  const exhausted=lr.status==='exhausted';
  const whenText=lr.resetAt?`${usageDate(lr.resetAt/1000)}（${formatCountdownZh(lr.resetAt)}）`:'正在等待获取重置时间…';
  const title=armed?'已预约额度重置后自动继续':exhausted?'自动继续多次仍受限':'已达额度上限';
  const winLabel=lr.windowMinutes===300?'5h 额度':lr.windowMinutes===10080?'周额度':'';
  el.className=`limit-recovery-banner${armed?' is-armed':''}`;
  el.dataset.sessionId=session.id;
  syncHtml(el,`<div class="lr-main"><span class="lr-icon" aria-hidden="true">${armed?'⏱':'!'}</span><div class="lr-text"><strong>${escapeHtml(title)}${winLabel?` · ${escapeHtml(winLabel)}`:''}</strong><small>重置时间：${escapeHtml(whenText)}</small></div></div><div class="lr-actions"><button type="button" class="lr-btn${armed?'':' primary'}" data-lr-toggle="${armed?'false':'true'}">${armed?'取消自动继续':'重置后自动继续'}</button><button type="button" class="lr-btn" data-lr-continue="true">立即继续</button></div>`);
}
async function sendQuickContinueCodex(text='请从上次中断处继续未完成的工作。'){
  const session=activeSession(),input=$('promptInput');
  if(!session||!input)return;
  input.value=text;saveDraft();autoResizePrompt();renderComposer();
  await sendTurn();
}
function syncCodexStopSendVisibility() {
  const stopBtn=$('interruptBtn'),sendBtn=$('sendBtn');
  const canInterrupt=Boolean(stopBtn && !stopBtn.disabled);
  const inputVal=$('promptInput')?.value || '';
  const activeId=activeSession()?.id || composerSessionId;
  const hasUploads=typeof imageUploads!=='undefined' && imageUploads.list(activeId || '$new-task').length>0;
  const hasCites=(codexCitationsBySession.get(activeId)||[]).length>0;
  const hasInput=Boolean(inputVal.trim() || state.attachments.length || state.pastedTexts.length || hasUploads || hasCites);
  sendBtn?.classList?.toggle?.('hidden-for-stop',canInterrupt && !hasInput);
  stopBtn?.classList?.toggle?.('hidden-for-send',canInterrupt && hasInput);
}
function renderComposer() {
  const session = activeSession();
  const draftNew = !session ? state.draftNewThread : null;
  const deviceId = session?.deviceId || draftNew?.deviceId || state.selectedDeviceId;
  const draftScope = session?.id || (draftNew ? '$draft-new-thread' : null);
  if (session && composerSessionId !== session.id) {
    closeComposerPopovers();
  }
  restoreDraft(draftScope);connectionStatus();
  contextTools?.render();
  renderQueuedInputs(session);
  const choices = choicesFor(draftScope);
  // Main controls share the same implementation as the new-task selectors.
  renderSelectors('', deviceId, choices);
  renderComposerSettings(deviceId, session || (draftNew ? { executionOwner: draftNew.executionMode === 'desktop' ? 'desktop' : 'runner' } : {}), choices);
  renderNewTaskSettings();
  const busy = ['running','starting','waiting_approval','waiting_input','interrupting'].includes(session?.status);
  const draft=drafts.get(draftScope);
  const pending=draft.pending;
  const awaiting=pending && ['queued','dispatched','uncertain','unknown'].includes(pending.state);
  const uploadTasks=imageUploads.list(composerSessionId || '$new-task');
  const uploadsBlocked=uploadTasks.some(task=>task.state==='loading' || task.state==='checking' || task.state==='uploading' || task.state==='error' && !task.dataUrl);
  const canSubmitTarget = Boolean((session && session.threadId) || draftNew);
  $('sendBtn').disabled = Boolean(state.restoringPreview || session?.cachedPreview || !canSubmitTarget || !device(deviceId)?.online || state.sending || state.uploading > 0 || uploadsBlocked || state.connection!=='connected' || awaiting);
  const codexReplyBanner=$('composerReplyBanner');
  const replyTarget=session ? (codexReplyBySession.get(session.id)||null) : null;
  if(codexReplyBanner){
    codexReplyBanner.classList?.toggle?.('hidden',!replyTarget);
    if(typeof syncHtml==='function')syncHtml(codexReplyBanner,replyTarget ? `<span class="crb-icon" aria-hidden="true">${CODEX_REPLY_SVG}</span><span class="crb-label">正在回复</span><button type="button" class="crb-preview" data-reply-jump="${escapeHtml(replyTarget.domId)}" title="跳转到该回答">${escapeHtml(replyTarget.preview)}</button><button type="button" class="crb-dismiss" data-reply-dismiss aria-label="取消回复" title="取消回复">×</button>` : '');
  }
  const codexCiteTray=$('codexCitationTray');
  const activeCites=session ? (codexCitationsBySession.get(session.id)||[]) : [];
  if(codexCiteTray){
    codexCiteTray.classList?.toggle?.('hidden',!activeCites.length);
    if(typeof renderCitationChipsHtml==='function')syncHtml(codexCiteTray,activeCites.length?renderCitationChipsHtml(activeCites):'');
  }
  if(typeof syncCitationHighlights==='function')syncCitationHighlights($('messages'),activeCites);
  syncCodexStopSendVisibility();
  syncPromptSuggestionsToggle();
  $('attachBtn').disabled = state.uploading > 0;
  $('sendBtn').title = busy ? '加入待发送消息' : '发送';
  $('sendBtn').setAttribute('aria-label',$('sendBtn').title);
  $('promptInput').placeholder=activeDockedQuestion
    ? (activeDockedQuestion.questions[Math.max(0,Math.min(activeDockedQuestion.questions.length-1,Number(questionStepState.get(activeDockedQuestion.item.id)?.index)||0))]?.options?.length
      ? '输入你自己的回答，或留空以使用上方所选选项（支持 Ctrl+V 粘贴图片）'
      : '输入你的回答（支持 Ctrl+V 粘贴图片）')
    : draftNew ? '发送第一条消息开始新对话…' : busy ? (isMobileLayout() ? '继续说，可引导…' : '写下一条消息，发送后可选择引导…') : '与 Codex 协作…';
  syncHtml($('attachmentTray'), state.pastedTexts.map(item => `<div class="pasted-text-chip" data-node-key="pasted-${escapeHtml(item.id)}" role="button" tabindex="0" data-preview-pasted="${escapeHtml(item.id)}" title="点击预览或展开完整内容"><span class="pasted-text-chip-icon" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg></span><span class="pasted-text-chip-meta"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(formatPastedTextStats(item.text))}</small></span><button type="button" class="pasted-text-chip-remove" data-remove-pasted="${escapeHtml(item.id)}" aria-label="移除 ${escapeHtml(item.name)}" title="移除">×</button></div>`).join('') + state.attachments.map(image => `<div class="attachment-preview" data-node-key="${escapeHtml(image.id)}"><img src="${escapeHtml(image.url)}" alt="${escapeHtml(image.name)}"><small>已上传，待发送</small><button type="button" data-remove-attachment="${escapeHtml(image.id)}" aria-label="移除 ${escapeHtml(image.name)}">×</button></div>`).join('') + uploadTasks.map(task=>`<div class="upload-task" role="status" data-node-key="upload-${escapeHtml(task.id)}">${task.dataUrl ? `<img src="${escapeHtml(task.dataUrl)}" alt="${escapeHtml(task.name)}">` : ''}<span>${escapeHtml(task.name)}</span><small>${escapeHtml(task.state==='selected' ? '本地图片，发送时上传' : task.state==='loading' ? '正在本地检查图片…' : task.state==='uploading' ? '正在上传图片…' : task.state==='checking' ? '正在核对上传结果…' : task.error)}</small>${['selected','error'].includes(task.state) ? `<button class="link-btn" type="button" data-remove-upload="${escapeHtml(task.id)}">移除</button>` : ''}</div>`).join(''));
  $('attachmentTray').querySelectorAll('[data-remove-pasted]').forEach(button => button.onclick = event => { event.stopPropagation(); state.pastedTexts = state.pastedTexts.filter(item => item.id !== button.dataset.removePasted); saveDraft(); renderComposer(); });
  $('attachmentTray').querySelectorAll('[data-preview-pasted]').forEach(chip => {
    chip.onclick = event => { if (event.target.closest('[data-remove-pasted]')) return; openPastedTextModal(chip.dataset.previewPasted); };
    chip.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openPastedTextModal(chip.dataset.previewPasted); } };
  });
  $('attachmentTray').querySelectorAll('[data-remove-attachment]').forEach(button => button.onclick = () => { state.attachments = state.attachments.filter(image => image.id !== button.dataset.removeAttachment);saveDraft(); renderComposer(); });
  $('attachmentTray').querySelectorAll('[data-remove-upload]').forEach(button=>button.onclick=()=>imageUploads.remove(button.dataset.removeUpload));
  const label=pending?.state==='uncertain' ? '发送结果待确认。输入已保留，请先核对最新对话。' : awaiting ? '正在确认发送结果，输入已保留…' : '';
  $('sendStatus').textContent=label;$('sendStatusActions').classList.toggle('hidden',!awaiting);
  $('releaseSendBtn').classList.toggle('hidden',pending?.state!=='uncertain');
  renderPromptSuggestion();
}
function renderComposerSettings(deviceId, session, choices) {
  const catalog = state.catalogs.get(deviceId);
  const settings = effectiveSettings(catalog, session || {}, choices, {nativeFast:Boolean(device(deviceId)?.nativeDesktop?.connected)});
  const name = settings.model?.displayName?.replace(/-(Sol|Astra|Luna|Terra)$/, ' $1') || choices.model || '正在读取模型…';
  const desktop=session?.executionOwner==='desktop' || (session?.source==='imported' && session?.executionOwner!=='runner');
  const permissionEditable=!desktop || Boolean(device(deviceId)?.nativeDesktop?.connected);
  $('permissionLabel').textContent = desktop ? `${settings.permissionPending ? '下次' : '桌面'} · ${settings.permissionLabel}` : settings.permissionLabel;
  $('permissionBtn').setAttribute('data-permission-level', settings.permission || '');
  syncHtml($('permissionBtnIcon'), codexPermIconSvg(settings.permission || ''));
  $('permissionBtn').title = desktop ? permissionEditable ? '选择下一条新回合使用的权限，当前运行中的回合不变' : '当前连接暂不支持从网页切换权限' : '选择权限';
  $('permissionBtn').disabled = !catalog;
  $('modelBtn').disabled = !catalog;
  const sliderEfforts=settings.efforts.filter(item=>item.reasoningEffort!=='persistent');
  const hasPersistent=settings.efforts.some(item=>item.reasoningEffort==='persistent');
  const isPersistent=settings.effort==='persistent';
  const isHighlighted=settings.effort==='ultra'||settings.effort==='ultrathink';
  const speedAttr=settings.fast?(settings.serviceTier==='ultrafast'?'ultrafast':'priority'):'';
  if(settings.effort&&!isPersistent)lastNonPersistentEffort=settings.effort;
  const sliderIndex=isPersistent?Math.max(0,sliderEfforts.length-1):Math.max(0,sliderEfforts.findIndex(item=>item.reasoningEffort===settings.effort));
  const fillPct=isPersistent?100:(sliderEfforts.length>1?(sliderIndex/(sliderEfforts.length-1))*100:(sliderEfforts.length===1?100:0));
  const effortTier=isPersistent?'persistent':(settings.effort||'medium');
  const effortText=settings.effort?(effortLabels[settings.effort]||settings.effort):'';
  syncHtml($('modelTriggerLabel'),settings.model?`<span class="model-trigger-name">${escapeHtml(name)}</span>${effortText?` <span class="model-trigger-effort" data-effort="${escapeHtml(effortTier)}">${escapeHtml(effortText)}</span>`:''}`:escapeHtml(composerModelLabel(settings)));
  $('modelBtn').title = composerModelLabel(settings);
  $('fastIndicator').classList.toggle('hidden',!settings.fast);
  $('fastModeBtn').setAttribute('aria-pressed',String(settings.fast));
  $('fastModeBtn').disabled=!settings.fastAvailable || settings.fastReadOnly;
  $('fastNativeNote').classList.toggle('hidden',!settings.fastReadOnly);
  const speed=settings.fastTier?.description?.match(/([\d.]+)x speed/i)?.[1];
  const fastHint=settings.fastReadOnly ? '桌面原生连接未接通，请恢复连接后切换 Fast' : !settings.fastAvailable ? '当前模型不支持 Fast 模式' : `${speed ? speed + ' 倍速度 · ' : ''}用量更多 · ${settings.fast ? '点击关闭 Fast' : '点击开启 Fast'} · 仅当前对话，下一条新回合生效${settings.fastPending ? '（待生效）' : ''}`;
  $('fastModeHint').textContent=fastHint; $('fastModeBtn').title=fastHint;
  $('strengthLabel').textContent = effortLabels[settings.effort] || settings.effort || '默认强度';
  $('strengthLabel').setAttribute('data-effort', effortTier);
  $('strengthPanel').setAttribute('data-effort', effortTier);
  const highQuota=isPersistent||isHighlighted||settings.fast;
  $('effortQuotaHint').classList.toggle('hidden',!highQuota);
  $('effortBarRow').classList.toggle('is-persistent',isPersistent);
  $('effortBarRow').setAttribute('data-effort',effortTier);
  $('effortBarRow').setAttribute('data-highlighted',String(isHighlighted));
  $('effortBarRow').setAttribute('data-speed',speedAttr);
  $('persistentEffortBtn').classList.toggle('hidden',!hasPersistent);
  $('persistentEffortBtn').setAttribute('aria-pressed',String(isPersistent));
  const fxSig=`${isPersistent?1:0}:${isHighlighted?1:0}:${speedAttr}`;
  if(fxSig!==codexFxSignature){
    codexFxSignature=fxSig;
    syncHtml($('effortFxHost'),buildEffortFxHtml({rotating:isPersistent,highlighted:isHighlighted,speed:speedAttr}));
  }
  $('modelLabel').textContent = name;
  const slider = $('effortSlider');
  slider.max = String(Math.max(0, sliderEfforts.length - 1));
  slider.value = String(sliderIndex);
  slider.disabled = sliderEfforts.length < 2 && !hasPersistent;
  slider.setAttribute('aria-valuetext', effortLabels[settings.effort] || settings.effort || '默认强度');
  slider.style.setProperty('--effort-fill', `${fillPct}%`);
  $('effortTrackFill').style.setProperty('--effort-fill', `${fillPct}%`);
  syncHtml($('effortDots'), sliderEfforts.map((_,i) => `<i${i<=sliderIndex||isPersistent?' class="passed"':''}></i>`).join(''));
  $('plusGoalDot')?.classList.toggle('hidden',!(contextTools?.goalSession===session?.id&&contextTools?.goalData?.goal));
  const mq=codexModelSearchQuery.trim().toLowerCase();
  const filteredModels=selectableModels(catalog || {}).filter(model=>!mq||`${model.displayName||''} ${model.model||''}`.toLowerCase().includes(mq));
  syncHtml($('modelOptions'), filteredModels.length?filteredModels.map(model => `<button type="button" role="menuitemradio" aria-checked="${settings.model?.model === model.model}" data-model="${escapeHtml(model.model)}"><span>${escapeHtml((model.displayName || model.model).replace(/-(Sol|Astra|Luna|Terra)$/, ' $1'))}</span><span class="model-option-check" aria-hidden="true">${settings.model?.model === model.model ? '✓' : ''}</span></button>`).join(''):'<div class="muted model-options-empty">没有匹配的模型</div>');
  $('modelOptions').querySelectorAll('[data-model]').forEach(button => button.onclick = () => {
    const model = catalog.models.find(item => item.model === button.dataset.model);
    renderSelectors('', deviceId, { ...choicesFor(), model:model.model, effort:model.defaultReasoningEffort || model.supportedReasoningEfforts?.[0]?.reasoningEffort || '' });
    const previous=state.sessionsChoices[settingsKey()];
    if (previous?.serviceTier && previous.serviceTier !== 'default' && !model.serviceTiers?.some(tier=>tier.id === previous.serviceTier)) previous.serviceTier='default';
    saveChoices(); showModelList(false); renderComposer(); $('modelListBtn').focus();
  });
  const currentPermission=effectiveSettings(catalog,session || {},{}).permissionLabel;
  const permissionNote=desktop ? `<p class="permission-note">当前：${escapeHtml(currentPermission)}。${permissionEditable ? '选择后随下一条新回合生效，正在运行的回合不变。' : '当前连接暂不支持从网页切换权限，请先恢复桌面原生连接。'}</p>` : '';
  const permCopy={
    'read-only':{title:'请求批准',desc:'编辑外部文件和使用互联网时始终询问'},
    'workspace-write':{title:'帮我批准',desc:'仅对检测到的风险操作请求批准'},
    'danger-full-access':{title:'完全访问权限',desc:'可不受限制地访问互联网和你电脑上的任何文件',danger:true}
  };
  syncHtml($('permissionMenu'), `<div class="permission-menu-head">应如何批准 Codex 操作？</div>`+permissionNote+`<button type="button" role="menuitemradio" class="perm-row" aria-checked="${!choices.permission}" data-permission=""><span class="perm-row-text"><span>沿用当前权限</span><small>${escapeHtml(currentPermission)}</small></span><i class="perm-check" aria-hidden="true">${!choices.permission?'✓':''}</i></button>` + (catalog?.permissions || []).map(mode => {
    const copy=permCopy[mode.id]||{title:mode.label,desc:''};
    const checked=choices.permission===mode.id;
    return `<button type="button" role="menuitemradio" class="perm-row${copy.danger?' perm-danger':''}" aria-checked="${checked}" data-permission="${escapeHtml(mode.id)}"><span class="perm-row-text"><span>${escapeHtml(copy.title)}</span>${copy.desc?`<small>${escapeHtml(copy.desc)}</small>`:''}</span><i class="perm-check" aria-hidden="true">${checked?'✓':''}</i></button>`;
  }).join(''));
  $('permissionMenu').querySelectorAll('[data-permission]').forEach(button => { button.disabled=Boolean(!permissionEditable && button.dataset.permission && button.dataset.permission !== session.nativePermission); button.onclick = () => { const val = button.dataset.permission; const key = settingsKey(); if (val && val !== session?.nativePermission) sessionPermissionDirty.add(key); else sessionPermissionDirty.delete(key); $('permissionSelect').value = val; saveChoices(); closeComposerPopovers(); renderComposer(); $('permissionBtn').focus(); }; });
  renderUsage();
}
function showModelList(show) {
  $('strengthPanel').classList.toggle('hidden', show); $('modelPanel').classList.toggle('hidden', !show);
  $('modelListBtn').setAttribute('aria-expanded', String(show));
}
function closeComposerPopovers() {
  $('modelPopover')?.classList.add('hidden'); $('permissionMenu')?.classList.add('hidden'); $('codexPlusMenu')?.classList.add('hidden');
  $('modelBtn')?.setAttribute('aria-expanded', 'false'); $('permissionBtn')?.setAttribute('aria-expanded', 'false'); $('codexPlusBtn')?.setAttribute('aria-expanded', 'false');
  closeCodexSlashMenu();
}
function closeCodexSlashMenu(){
  codexSlashState={open:false,items:[],activeIndex:0};
  $('codexSlashMenu')?.classList.add('hidden');
}
function codexSlashCommands(){
  return [
    {id:'model',label:'/model',desc:'切换模型与推理强度',tag:'内置',run:()=>{toggleComposerPopover('model');}},
    {id:'fast',label:'/fast',desc:'切换 Fast 加速模式',tag:'内置',run:()=>{$('fastModeBtn')?.click();}},
    {id:'permission',label:'/permission',desc:'切换权限审批模式',tag:'内置',run:()=>{toggleComposerPopover('permission');}},
    {id:'skill',label:'/skill',desc:'选择技能 ($)',tag:'内置',run:()=>{void contextTools?.open('skills');}},
    {id:'mention',label:'/mention',desc:'引用对话、文件或应用 (@)',tag:'内置',run:()=>{void contextTools?.open('chats');}},
    {id:'goal',label:'/goal',desc:'管理当前对话目标',tag:'内置',run:()=>{void contextTools?.openGoal();}},
    {id:'compact',label:'/compact',desc:'压缩当前对话上下文',tag:'指令',run:()=>{void compactActiveSession();}},
    {id:'side',label:'/side',desc:'打开侧聊并提问',tag:'内置',run:()=>{openSideChatWithPrompt('');}},
    {id:'btw',label:'/btw',desc:'快速在侧聊中插问',tag:'内置',run:()=>{openSideChatWithPrompt('');}},
    {id:'fork',label:'/fork',desc:'从当前最新回复分叉对话',tag:'指令',run:()=>{void forkLatestResponse();}},
    {id:'new',label:'/new',desc:'新建远程对话',tag:'内置',run:()=>{openNewThreadFlow();}}
  ];
}
function renderCodexSlashMenu(){
  const menu=$('codexSlashMenu');
  if(!menu)return;
  if(!codexSlashState.open||!codexSlashState.items.length){menu.classList.add('hidden');return;}
  menu.classList.remove('hidden');
  syncHtml(menu,codexSlashState.items.map((cmd,idx)=>`<button type="button" role="option" class="slash-item${idx===codexSlashState.activeIndex?' active':''}" aria-selected="${idx===codexSlashState.activeIndex}" data-codex-slash-idx="${idx}"><span class="slash-item-main"><strong>${escapeHtml(cmd.label)}</strong><small>${escapeHtml(cmd.desc)}</small></span><span class="slash-item-tag">${escapeHtml(cmd.tag)}</span></button>`).join(''));
}
function updateCodexSlashMenu(){
  const input=$('promptInput');
  if(!input){closeCodexSlashMenu();return;}
  const match=input.value.match(/^\/([^\s\r\n]*)$/);
  if(!match){closeCodexSlashMenu();return;}
  const q=match[1].toLowerCase();
  const items=codexSlashCommands().filter(cmd=>!q||cmd.id.includes(q)||cmd.desc.toLowerCase().includes(q));
  if(!items.length){closeCodexSlashMenu();return;}
  codexSlashState={open:true,items,activeIndex:Math.min(codexSlashState.activeIndex,items.length-1)};
  renderCodexSlashMenu();
}
function executeCodexSlashItem(item){
  const input=$('promptInput');
  closeCodexSlashMenu();
  if(!item)return;
  if(item.insert){
    if(input){input.value=item.insert;autoResizePrompt();saveDraft();input.focus();}
    return;
  }
  if(input){input.value='';autoResizePrompt();saveDraft();}
  item.run?.();
}
function toggleComposerPopover(kind) {
  const panel = $(kind === 'model' ? 'modelPopover' : 'permissionMenu');
  const opening = panel.classList.contains('hidden'); closeComposerPopovers();
  if (!opening) return;
  panel.classList.remove('hidden'); $(kind === 'model' ? 'modelBtn' : 'permissionBtn').setAttribute('aria-expanded', 'true');
  if (kind === 'model') { showModelList(false); $('effortSlider').focus(); }
  else panel.querySelector('button[aria-checked="true"]')?.focus();
}
function saveChoices() {
  const session=activeSession(), key=session?.id || settingsKey();
  const nextChoice = { ...state.sessionsChoices[key], model:$('modelSelect').value, effort:$('effortSelect').value };
  const selectedPerm = $('permissionSelect').value;
  if (!session || (selectedPerm && selectedPerm !== session.nativePermission)) {
    nextChoice.permission = selectedPerm;
  } else {
    delete nextChoice.permission;
    sessionPermissionDirty.delete(key);
  }
  state.sessionsChoices[key] = nextChoice;
  // Fast is a conversation setting. Never retain a stale device-wide Fast flag.
  if (!session) {
    const deviceKey=`device:${state.selectedDeviceId}`;
    if (Object.hasOwn(state.sessionsChoices[deviceKey] || {},'serviceTier')) delete state.sessionsChoices[deviceKey].serviceTier;
  }
  try { safeStorageSet('codex-relay-send-options', JSON.stringify(state.sessionsChoices)); } catch { /* session still works */ }
}
async function addImages(files) {
  $('composeError').textContent = '';saveDraft();const scope=composerSessionId || '$new-task';
  try {
    for (const file of files) {
      await imageUploads.add(scope,file,activeSession()?.deviceId || state.draftNewThread?.deviceId || state.selectedDeviceId);
    }
  } catch (error) { $('composeError').textContent = error.message; }
  finally { $('imageInput').value = ''; renderComposer(); }
}
async function openProjects() {
  if(projectSaving)return;
  projectSorter?.cancel();
  closeMobileNavigation();
  const request=++projectManagerRequest,deviceId=state.selectedDeviceId;projectManager=null;
  $('projectModal').classList.remove('hidden'); $('projectError').textContent = '';$('projectSortStatus').textContent='';$('projectChoices').inert=false;
  $('saveProjectsBtn').disabled=true;syncHtml($('projectChoices'),'<p class="muted">正在读取项目…</p>');
  try {
    const result=await api(`/api/projects?device=${encodeURIComponent(deviceId)}`);
    if(request!==projectManagerRequest || $('projectModal').classList.contains('hidden'))return;
    projectSettingsAvailable=Object.hasOwn(result,'projectOrder');
    projectOrder.restore(deviceId,result.projectOrder);state.projects=result.projects;
    projectManager=new ProjectManagement(result.projects,projectOrder,deviceId,Array.isArray(result.projectOrder));renderProjectManagement();$('saveProjectsBtn').disabled=false;
  } catch (error) { if(request===projectManagerRequest)$('projectError').textContent=error.message; }
}
function renderProjectManagement(){
  if(!projectManager)return;
  const rows=projectManager.rows();
  syncHtml($('projectChoices'),rows.map((project,index)=>`<div class="managed-project" role="listitem" data-project-row="${escapeHtml(project.id)}" data-node-key="managed-${escapeHtml(project.id)}"><label class="project-choice"><input type="checkbox" data-project-enabled="${escapeHtml(project.id)}"${projectManager.enabled.has(project.id) ? ' checked' : ''}><span><strong>${escapeHtml(project.name)}</strong><small>${escapeHtml(project.cwd)} · ${project.sessionCount || 0} 条对话</small></span></label><button type="button" class="project-drag-handle" data-project-drag="${escapeHtml(project.id)}" aria-label="调整${escapeHtml(project.name)}顺序，当前第 ${index+1} 位" aria-describedby="projectSortHint" title="拖动排序，也可用上下方向键"><svg width="16" height="22" viewBox="0 0 16 22" fill="currentColor" aria-hidden="true"><circle cx="5" cy="5" r="1.5"/><circle cx="11" cy="5" r="1.5"/><circle cx="5" cy="11" r="1.5"/><circle cx="11" cy="11" r="1.5"/><circle cx="5" cy="17" r="1.5"/><circle cx="11" cy="17" r="1.5"/></svg></button></div>`).join('') || '<p class="muted">这台电脑还没有项目。</p>');
  for(const input of $('projectChoices').querySelectorAll('[data-project-enabled]')){input.checked=projectManager.enabled.has(input.dataset.projectEnabled);input.onchange=()=>projectManager.setEnabled(input.dataset.projectEnabled,input.checked);}
  if(projectSorter && projectSorter.container!==$('projectChoices')){projectSorter.destroy();projectSorter=null;}
  if(!projectSorter)projectSorter=new ProjectSorter({container:$('projectChoices'),
    canStart:()=>Boolean(projectManager) && !projectSaving,
    onMove:(id,index)=>{
      if(!projectManager?.move(id,index))return;
      const name=projectManager.rows().find(project=>project.id===id)?.name;
      renderProjectManagement();
      if($('projectSortStatus'))$('projectSortStatus').textContent=`${name} 已移至第 ${index+1} 位`;
      [...$('projectChoices').querySelectorAll('[data-project-drag]')].find(handle=>handle.dataset.projectDrag===id)?.focus({preventScroll:true});
    }});
}
function closeProjects(){projectSorter?.cancel();projectManagerRequest++;projectManager=null;$('projectModal').classList.add('hidden');}
async function saveProjects() {
  if(!projectManager || projectSaving)return;
  projectSaving=true;
  const draft=projectManager;
  const button=$('saveProjectsBtn'),choices=$('projectChoices');
  button.disabled=true;button.textContent='正在保存…';
  try {
    $('projectError').textContent='';
    projectSorter?.finish();
    choices.inert=true;
    const settings=draft.settings();
    let result;
    if(projectSettingsAvailable){
      result=await api('/api/projects',{method:'PATCH',body:JSON.stringify(settings)});
      if(!Array.isArray(result.projectOrder))throw new Error('服务器没有确认项目顺序已保存。');
    }else if(settings.visibilityChanges.length){
      const hiddenProjects=draft.projects.filter(project=>!draft.enabled.has(project.id)).map(project=>project.id);
      result=await api('/api/projects',{method:'PATCH',body:JSON.stringify({hiddenProjects})});
    }
    if(result?.sessions){
      state.restoreSessionId=null;
      applyEvent({type:'snapshot',devices:state.devices,sessions:result.sessions,projects:result.projects});
    }
    projectOrder.restore(draft.deviceId,result?.projectOrder ?? settings.projectOrder);
    closeProjects();render();
  } catch (error) { $('projectError').textContent = error.message; }
  finally { projectSaving=false;choices.inert=false;button.disabled=false;button.textContent='保存'; }
}
function openDeviceSettings(){
  const selected=device(state.selectedDeviceId);if(!selected)return;
  closeMobileNavigation();state.deviceSettingsId=selected.id;$('computerNameInput').value=selected.name || '';
  syncHtml($('computerIconTheme'),'<option value="auto">自动识别</option>'+appIconThemes.map(theme=>`<option value="${theme.id}">${theme.name}</option>`).join(''));
  $('computerIconTheme').value=selected.iconTheme||'auto';$('computerIconField').hidden=selected.kind!=='local';
  $('computerIconTheme').disabled=typeof selected.iconTheme!=='string';
  $('computerIconHelp').textContent=typeof selected.iconTheme==='string'?'用于此电脑网址的手机桌面图标。已安装图标可能需要浏览器更新后才变化。':'后台更新后可选择图标样式。';
  $('computerIconTheme').onchange=renderComputerIconPreview;renderComputerIconPreview();
  $('computerIdentity').textContent='当前电脑 · '+(selected.online ? '已连接' : '离线')+' · '+selected.id;
  $('deviceSettingsError').textContent='';$('deviceSettingsModal').classList.remove('hidden');$('computerNameInput').focus();
}
function renderComputerIconPreview(){
  const selected=device(state.deviceSettingsId),choice=$('computerIconTheme').value||'auto';
  const style=choice==='auto'?(selected?.appIconStyle||resolveAppIcon(selected?.name).id):choice;
  $('computerIconPreview').src='/app-icon-'+style+'-icon.svg';
}
async function saveDeviceSettings(event){
  event.preventDefault();$('saveDeviceSettingsBtn').disabled=true;$('deviceSettingsError').textContent='';
  try{const name=validateComputerName($('computerNameInput').value),selected=device(state.deviceSettingsId);const result=await api('/api/devices/'+encodeURIComponent(state.deviceSettingsId)+'/name',{method:'PATCH',body:JSON.stringify({name,...(selected?.kind==='local'&&!$('computerIconTheme').disabled?{iconTheme:$('computerIconTheme').value}:{})})});applyEvent({type:'device',...result.device});renderDevices();$('deviceSettingsModal').classList.add('hidden');}
  catch(error){$('deviceSettingsError').textContent=error.message;}
  finally{$('saveDeviceSettingsBtn').disabled=false;}
}
function newTaskDeviceId(preferredDeviceId) {
  const candidates=[
    preferredDeviceId,
    (typeof activeSidebarDeviceScope==='function' ? activeSidebarDeviceScope() : ''),
    activeSession()?.deviceId,
    state.selectedDeviceId
  ].filter(Boolean);
  for(const id of candidates){
    if(device(id)?.online)return id;
  }
  return state.devices.find(item=>item.kind==='local')?.id || state.selectedDeviceId;
}
function projectAgentHref(projectId,execution){
  const project=`project=${encodeURIComponent(projectId)}`;
  return `/agent-tasks.html?${project}${execution ? `&execution=${encodeURIComponent(execution)}` : ''}`;
}
function renderNewTaskProjects(preferredId = $('newTaskProject').value) {
  const deviceId = newTaskDeviceId();
  const projects = projectsForDevice(state.projects, deviceId);
  syncHtml($('newTaskProject'), '<option value="" disabled>选择项目</option>' + projects.map(project => `<option value="${escapeHtml(project.id)}">${escapeHtml(project.name)}</option>`).join('') + '<option value="device-default">默认目录</option>');
  $('newTaskProject').value = projects.some(project => project.id === preferredId) ? preferredId : projects.length ? '' : 'device-default';
  renderNewTaskDirectory();
}
function renderNewTaskDirectory() {
  const selected = projectsForDevice(state.projects,newTaskDeviceId()).find(project => project.id === $('newTaskProject').value);
  const cwd = selected?.cwd || ($('newTaskProject').value === 'device-default' ? device(newTaskDeviceId())?.cwd : null);
  $('newTaskDirectory').textContent = cwd ? '工作目录：' + cwd : '请选择这次任务所在的项目。';
  renderNewTaskExecution();
}
function renderNewTaskExecution(){
  const native=device(newTaskDeviceId())?.nativeDesktop;
  $('newTaskExecutionHint').textContent=$('newTaskExecutionMode').value==='runner' ? '独立执行会占用此对话；Codex 桌面同时打开时可能无法编辑。' : native?.connected && native.capabilities?.createThreads ? '手机网页与 Codex 桌面共用执行器，可以继续同一条对话。' : '桌面连接暂未支持双端新建。创建时会提示原因，不会改走独立执行。';
}
function renderNewTaskSettings() {
  const setup=state.newTaskSetup;if(!setup)return;
  const external=($('newTaskExecutor')?.value || 'codex')!=='codex';
  if($('newTaskCodexSettings'))$('newTaskCodexSettings').hidden=external;
  if(external){
    $('createTaskBtn').disabled=Boolean(setup.submitting);
    $('createTaskBtn').textContent='打开任务面板';
    $('modalError').textContent='';
    return;
  }
  renderSelectors('new',setup.deviceId,setup.choices);
  for(const id of ['newModelSelect','newEffortSelect','newPermissionSelect'])$(id).disabled ||= setup.loading || setup.submitting;
  $('createTaskBtn').disabled=Boolean(setup.loading || setup.submitting);
  $('createTaskBtn').textContent=setup.error ? '重新读取设置' : '创建对话';
  if(setup.loading)$('modalError').textContent='正在读取新对话设置…';
  else if(setup.error)$('modalError').textContent=setup.error;
}
function finishNewTaskSettings(setup,catalog) {
  if(state.newTaskSetup!==setup)return;
  if(setup.timeoutId)clearTimeout(setup.timeoutId);
  const model=selectableModels(catalog).find(item=>item.model===setup.choices.model) || (!setup.choices.model ? preferredModel(catalog) : null);
  const efforts=model?.supportedReasoningEfforts || [];
  const desired=setup.choices.effort || model?.defaultReasoningEffort || catalog.defaultEffort;
  const permission=setup.choices.permission ?? setup.desktopDefaultPermission ?? '';
  setup.choices={model:setup.choices.model || model?.model || '',effort:efforts.some(item=>item.reasoningEffort===desired) ? desired : model?.defaultReasoningEffort || efforts[0]?.reasoningEffort || '',permission:catalog.permissions?.some(item=>item.id===permission) ? permission : ''};
  setup.loading=false;setup.error=null;state.catalogs.set(setup.deviceId,catalog);$('modalError').textContent='';renderNewTaskSettings();
}
async function loadNewTaskSettings(setup) {
  try {
    const catalog=await api(`/api/devices/${encodeURIComponent(setup.deviceId)}/catalog`);
    if(state.newTaskSetup!==setup)return;
    if(catalog.creationSettingsRevision!==1)throw new Error('远程后台尚未加载新建对话修复，请先更新后台。');
    setup.desktopDefaultPermission=catalog.desktopDefaultPermission;
    setup.preferencesLoaded=true;
    const loaded=!catalog.pending ? catalog : setup.catalogEvent;
    if(loaded && !loaded.pending)finishNewTaskSettings(setup,loaded);
    else {
      setup.timeoutId=setTimeout(()=>{
        if(state.newTaskSetup!==setup || !setup.loading)return;
        setup.loading=false;setup.error='模型列表读取超时，请点“重新读取设置”重试。';renderNewTaskSettings();
      },12000);
      renderNewTaskSettings();
    }
  } catch(error) {
    if(state.newTaskSetup!==setup)return;
    setup.loading=false;setup.error=error.message;renderNewTaskSettings();
  }
}
function openModal() {
  closeComposerPopovers();const pending=drafts.get('$new-task').pending,existing=choicesFor();
  const setup={deviceId:newTaskDeviceId(),choices:pending?.body || {model:existing.model,effort:existing.effort},loading:true};
  state.newTaskSetup=setup;$('newTaskExecutionMode').value=pending?.body.executionMode || 'desktop';
  if($('newTaskExecutor'))$('newTaskExecutor').value='codex';
  renderNewTaskProjects(pending?.body.projectId || state.codexProjectFilter || state.activeProjectId);$('newTaskModal').classList.remove('hidden');$('newTaskProject').focus();
  renderNewTaskSettings();loadNewTaskSettings(setup);
}
function closeModal() { if(state.newTaskSetup?.timeoutId)clearTimeout(state.newTaskSetup.timeoutId);state.newTaskSetup=null;$('newTaskModal').classList.add('hidden'); }
function saveNewTaskChoices(modelChanged=false) {
  const setup=state.newTaskSetup;if(!setup || setup.loading || setup.submitting)return;
  setup.choices={model:$('newModelSelect').value,effort:modelChanged ? '' : $('newEffortSelect').value,permission:$('newPermissionSelect').value};
  finishNewTaskSettings(setup,state.catalogs.get(setup.deviceId));
}

async function createTask() {
  const setup=state.newTaskSetup;
  const executor=$('newTaskExecutor')?.value;
  if(executor==='dsh-cli' || executor==='antigravity-cli'){
    const projectId=$('newTaskProject').value;
    if(!projectId)return ($('modalError').textContent='请选择项目。');
    saveDraft();location.assign(projectAgentHref(projectId,executor));return;
  }
  if(setup && (setup.loading || setup.submitting))return;
  if(setup?.error) {
    setup.error=null;setup.loading=true;setup.preferencesLoaded=false;setup.catalogEvent=null;renderNewTaskSettings();await loadNewTaskSettings(setup);return;
  }
  const deviceId = newTaskDeviceId();
  const catalog=state.catalogs.get(deviceId);
  if(!catalog || catalog.pending)return ($('modalError').textContent='模型和权限尚未读取完成，请稍后创建。');
  if(!catalog.models?.some(item=>item.model===$('newModelSelect').value))return ($('modalError').textContent='请选择可用的模型。');
  if(!catalog.permissions?.some(item=>item.id===$('newPermissionSelect').value))return ($('modalError').textContent='请选择新对话的权限。');
  if(!device(deviceId)?.online)return ($('modalError').textContent='执行电脑未连接，请恢复连接后创建。');
  const projectId = $('newTaskProject').value;
  if (!projectId) return ($('modalError').textContent = '请选择项目。');
  const project = projectsForDevice(state.projects, deviceId).find(item => item.id === projectId);
  const cwd = project?.cwd || (projectId === 'device-default' ? device(deviceId)?.cwd : null);
  if (!cwd) return ($('modalError').textContent = '项目已不可用，请重新选择。');
  state.restoreSessionId=null;
  if(setup)setup.submitting=true;
  $('createTaskBtn').disabled = true;
  if($('newTaskExecutionMode').value==='desktop'){
    try{const runtime=await api('/api/runtime');if(runtime.threadOwnershipRevision!==1)throw new Error('该电脑后台尚未加载双端新建修复，请先更新远程服务。');}
    catch(error){if(setup)setup.submitting=false;$('modalError').textContent=error.message;$('createTaskBtn').disabled=false;return;}
  }
  try {
    if(setup && state.newTaskSetup!==setup)return;
    const body={deviceId,cwd,executionMode:$('newTaskExecutionMode').value,projectId:project?.id,model:$('newModelSelect').value,effort:$('newEffortSelect').value,permission:$('newPermissionSelect').value};
    const previous=drafts.get('$new-task').pending;
    const id=previous && JSON.stringify(previous.body)===JSON.stringify(body) ? previous.id : requestId();
    drafts.set('$new-task',{text:'',attachments:[],pending:{id,body}});
    const result=await api('/api/sessions',{method:'POST',body:JSON.stringify({...body,requestId:id})});
    // A new thread starts with an empty composer; existing chat drafts stay put.
    drafts.set(result.session.id,{text:'',attachments:[]});
    drafts.set('$new-task',{text:'',attachments:[]});
    state.sessions=state.sessions.filter(item=>item.id!==result.session.id);state.sessions.unshift(result.session);
    state.draftNewThread=null;
    state.activeSessionId=result.session.id;state.activeProjectId=sessionProjectId(result.session);state.selectedDeviceId=result.session.deviceId;
    closeModal();render();
  }
  catch (error) { $('modalError').textContent = error.message; }
  finally { if(setup)setup.submitting=false;$('createTaskBtn').disabled = false; }
}

async function sendTurn() {
  const session = activeSession(); const rawText = $('promptInput').value.trim();
  if (!session && state.draftNewThread) {
    const draftNew = state.draftNewThread;
    const scope = '$draft-new-thread';
    const selected = imageUploads.list(scope);
    const context = [...(drafts.get(scope).context || [])];
    const pastedTexts = [...state.pastedTexts];
    const prompt = serializePastedTextsIntoPrompt(pastedTexts, rawText);
    if ((!prompt && !context.length && !state.attachments.length && !selected.length) || state.sending || $('sendBtn').disabled) return;
    state.sending = true; $('composeError').textContent = ''; renderComposer();
    saveDraft();
    try {
      const deviceId = draftNew.deviceId || newTaskDeviceId();
      if (draftNew.executionMode === 'desktop') {
        const runtime = await api('/api/runtime');
        if (runtime.threadOwnershipRevision !== 1) throw new Error('该电脑后台尚未加载双端新建修复，请先更新远程服务。');
      }
      await imageUploads.upload(scope, selected.map(task => task.id));
      const saved = drafts.get(scope);
      const imageIds = (saved.attachments || []).map(image => image.id);
      const catalogProjects = projectsForDevice(state.projects, deviceId);
      const catalogProject = catalogProjects.find(item => item.id === draftNew.projectId)
        || (draftNew.cwd ? catalogProjects.find(item => String(item.cwd || '').toLowerCase() === String(draftNew.cwd).toLowerCase()) : null);
      const catalog = state.catalogs.get(deviceId);
      const existing = choicesFor(scope);
      const model = catalog ? (selectableModels(catalog).find(item => item.model === existing.model) || preferredModel(catalog)) : null;
      const efforts = model?.supportedReasoningEfforts || [];
      const desiredEffort = existing.effort || model?.defaultReasoningEffort || catalog?.defaultEffort || '';
      const effort = efforts.length ? (efforts.some(item => item.reasoningEffort === desiredEffort) ? desiredEffort : model?.defaultReasoningEffort || efforts[0]?.reasoningEffort || '') : '';
      const permission = catalog?.permissions?.some(item => item.id === existing.permission) ? existing.permission : '';
      const body = {
        deviceId,
        cwd: draftNew.cwd,
        executionMode: draftNew.executionMode || 'desktop',
        ...(catalogProject ? { projectId: catalogProject.id } : {}),
        ...(model?.model ? { model: model.model } : {}),
        ...(effort ? { effort } : {}),
        ...(permission ? { permission } : {}),
        prompt,
        attachments: imageIds,
        ...(context.length ? { context } : {})
      };
      const previous = saved.pending;
      const id = previous && JSON.stringify(previous.body) === JSON.stringify(body) ? previous.id : requestId();
      saved.pending = { id, body, state: 'unknown' };
      drafts.set(scope, saved);
      const result = await api('/api/sessions', { method: 'POST', body: JSON.stringify({ ...body, requestId: id }) });
      if (rawText) promptHistory.push(rawText);
      promptHistoryNav.reset();
      state.draftNewThread = null;
      drafts.set(scope, { text: '', attachments: [], pastedTexts: [] });
      drafts.set(result.session.id, { text: '', attachments: [], pastedTexts: [] });
      state.attachments = [];
      state.pastedTexts = [];
      composerSessionId = null;
      state.restoreSessionId = null;
      state.sessions = state.sessions.filter(item => item.id !== result.session.id);
      state.sessions.unshift(result.session);
      state.activeSessionId = result.session.id;
      state.activeProjectId = sessionProjectId(result.session);
      state.selectedDeviceId = result.session.deviceId;
      try { safeStorageSet('codex-relay-active-session', state.activeSessionId); } catch {}
      if (result.delivery) applyDelivery(result.delivery);
      render();
      void loadCodexRelations(result.session);
    } catch (error) {
      if (error.status && error.status < 500) drafts.clearPending(scope);
      $('composeError').textContent = error.message;
    } finally {
      state.sending = false;
      renderComposer();
    }
    return;
  }
  const cites=session ? [...(codexCitationsBySession.get(session.id)||[])] : [];
  const pastedTexts=[...state.pastedTexts];
  if(session && !cites.length && !pastedTexts.length && !state.attachments.length && !(imageUploads.list(session.id)||[]).length){
    const btwMatch=rawText.match(/^\/(?:side|btw)(?:\s+([\s\S]*))?$/i);
    if(btwMatch){
      $('promptInput').value='';autoResizePrompt();saveDraft();closeCodexSlashMenu();
      openSideChatWithPrompt((btwMatch[1]||'').trim());
      return;
    }
    if(/^\/compact$/i.test(rawText)){
      $('promptInput').value='';autoResizePrompt();saveDraft();closeCodexSlashMenu();
      await compactActiveSession();
      return;
    }
    if(/^\/fork$/i.test(rawText)){
      $('promptInput').value='';autoResizePrompt();saveDraft();closeCodexSlashMenu();
      await forkLatestResponse();
      return;
    }
  }
  const replyTarget=session ? (codexReplyBySession.get(session.id)||null) : null;
  const allCites=replyTarget ? [{kind:'quote',text:replyTarget.text,comment:''},...cites] : cites;
  const promptWithPasted=serializePastedTextsIntoPrompt(pastedTexts,rawText);
  const text=typeof serializeCitationsIntoPrompt==='function' ? serializeCitationsIntoPrompt(allCites,promptWithPasted) : (replyTarget ? `${replyTarget.text.split(/\r?\n/).map(l=>`> ${l}`).join('\n')}${promptWithPasted ? `\n\n${promptWithPasted}` : ''}` : promptWithPasted);
  const selected=imageUploads.list(session?.id);
  const context=[...(drafts.get(session?.id).context || [])];
  if (!session || (!text && !context.length && !state.attachments.length && !selected.length) || state.sending || $('sendBtn').disabled) return;
  const imageIds=[...state.attachments.map(image=>image.id),...selected.map(task=>task.id)],choices=choicesFor(),target={...session};
  state.sending = true; $('composeError').textContent = ''; renderComposer();
  saveDraft();let draft;
  try {
    await imageUploads.upload(session.id,selected.map(task=>task.id));
    const saved=drafts.get(session.id);
    if(imageIds.some(id=>!saved.attachments.some(image=>image.id===id)))throw new Error('附件已改变，消息尚未发送，请检查后重试。');
    const body={...turnInput(target,text,imageIds,choices),...(context.length ? {context} : {})},previous=saved.pending;
    const id=previous && JSON.stringify(previous.body)===JSON.stringify(body) ? previous.id : requestId();
    saved.pending={id,body,state:'unknown'};drafts.set(session.id,saved);
    draft={text,attachments:saved.attachments.filter(image=>imageIds.includes(image.id))};pendingSends.set(session.id,draft);
    const result=await api(`/api/sessions/${session.id}/turns`, { method:'POST', body:JSON.stringify({ ...body,requestId:id }) });
    if(rawText)promptHistory.push(rawText);
    promptHistoryNav.reset();
    saved.pastedTexts=[];drafts.set(session.id,saved);
    if(composerSessionId===session.id)state.pastedTexts=[];
    codexCitationsBySession.delete(session.id);
    codexReplyBySession.delete(session.id);
    if(result.delivery)applyDelivery(result.delivery);await reconcileDelivery(session.id);
  }
  catch (error) {if(draft && error.status && error.status<500)drafts.clearPending(session.id);if(!draft?.confirmed && composerSessionId===session.id)$('composeError').textContent=error.message;if(draft)await reconcileDelivery(session.id);}
  finally { state.sending=false; renderComposer(); }
}

function newThreadPaletteProjects() {
  const scope = typeof activeSidebarDeviceScope==='function' ? activeSidebarDeviceScope() : state.selectedDeviceId;
  const deviceIds = scope ? [scope] : [...new Set([newTaskDeviceId(), ...state.devices.filter(d=>d.online).map(d=>d.id)])];
  const ordered = projectList(scope);
  const seenIds = new Set(ordered.map(p => p.id));
  const seenKeys = new Set(ordered.map(p => `${p.deviceId}:${String(p.cwd || '').toLowerCase()}`).filter(k => !k.endsWith(':')));
  const merged = ordered.map(p => {
    const dev = device(p.deviceId);
    const label = (!scope && dev?.kind==='remote') ? `${p.name} · ${dev.name}` : p.name;
    return { id: p.id, name: label, cwd: p.cwd || '', deviceId: p.deviceId || newTaskDeviceId() };
  });
  for (const did of deviceIds) {
    const dev = device(did);
    for (const cp of projectsForDevice(state.projects, did)) {
      const cwdKey = `${did}:${String(cp.cwd || '').toLowerCase()}`;
      if (seenIds.has(cp.id) || (cp.cwd && seenKeys.has(cwdKey))) continue;
      seenIds.add(cp.id);
      if (cp.cwd) seenKeys.add(cwdKey);
      const label = (!scope && dev?.kind==='remote') ? `${cp.name} · ${dev.name}` : cp.name;
      merged.push({ id: cp.id, name: label, cwd: cp.cwd || '', deviceId: did });
    }
  }
  return merged;
}
function newThreadSummaryText() {
  const deviceId = newTaskDeviceId();
  const catalog = state.catalogs.get(deviceId);
  const existing = choicesFor();
  const model = catalog ? (selectableModels(catalog).find(item => item.model === existing.model) || preferredModel(catalog)) : null;
  const modelName = model?.displayName || model?.model || existing.model || '桌面默认模型';
  const effort = existing.effort || model?.defaultReasoningEffort || '';
  const effortText = effort ? (effortLabels[effort] || effort) : '';
  return ['与桌面共用', modelName, effortText].filter(Boolean).join(' · ');
}
function enterDraftNewThread(projectId) {
  const allGrouped = projectList('');
  const grouped = allGrouped.find(item => item.id === projectId);
  const directCatalog = state.projects.find(item => item.id === projectId);
  const deviceId = newTaskDeviceId(grouped?.deviceId || directCatalog?.deviceId);
  const selectedDevice = device(deviceId);
  const catalogProjects = projectsForDevice(state.projects, deviceId);
  const catalogProject = catalogProjects.find(item => item.id === projectId)
    || (grouped?.cwd ? catalogProjects.find(item => String(item.cwd || '').toLowerCase() === String(grouped.cwd).toLowerCase()) : null);
  const cwd = catalogProject?.cwd || grouped?.cwd || directCatalog?.cwd || (projectId === 'device-default' ? selectedDevice?.cwd : null);
  if (!cwd) throw new Error('项目已不可用，请重新选择。');
  saveDraft();
  const previousSessionId = state.activeSessionId || state.draftNewThread?.previousSessionId || null;
  if (!state.draftNewThread) {
    drafts.set('$draft-new-thread', { text: '', attachments: [] });
  }
  state.draftNewThread = {
    deviceId,
    projectId: catalogProject?.id || projectId,
    projectName: catalogProject?.name || grouped?.name || '未命名项目',
    cwd,
    executionMode: 'desktop',
    previousSessionId
  };
  state.restoreSessionId = null;
  state.activeSessionId = null;
  state.activeProjectId = state.draftNewThread.projectId;
  state.selectedDeviceId = deviceId;
  requestCatalog(deviceId);
  closeMobileNavigation();
  render();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => $('promptInput')?.focus?.());
  return state.draftNewThread;
}
function exitDraftNewThread() {
  const prevId = state.draftNewThread?.previousSessionId || null;
  state.draftNewThread = null;
  const target = (prevId ? state.sessions.find(s => s.id === prevId && !s.hidden && !s.archived) : null)
    || state.sessions.find(s => !s.hidden && !s.archived && s.deviceId === state.selectedDeviceId)
    || state.sessions.find(s => !s.hidden && !s.archived);
  if (target) void openSession(target.id);
  else render();
}
async function createQuickThreadInProject(projectId) {
  if (quickCreatingThread) return null;
  const deviceId = newTaskDeviceId();
  const selectedDevice = device(deviceId);
  if (!selectedDevice?.online) throw new Error('执行电脑未连接，请恢复连接后创建。');
  const catalogProjects = projectsForDevice(state.projects, deviceId);
  const grouped = projectList().find(item => item.id === projectId);
  const catalogProject = catalogProjects.find(item => item.id === projectId)
    || (grouped?.cwd ? catalogProjects.find(item => String(item.cwd || '').toLowerCase() === String(grouped.cwd).toLowerCase()) : null);
  const cwd = catalogProject?.cwd || grouped?.cwd || (projectId === 'device-default' ? selectedDevice.cwd : null);
  if (!cwd) throw new Error('项目已不可用，请重新选择。');
  const catalog = state.catalogs.get(deviceId);
  const existing = choicesFor();
  const model = catalog ? (selectableModels(catalog).find(item => item.model === existing.model) || preferredModel(catalog)) : null;
  const efforts = model?.supportedReasoningEfforts || [];
  const desiredEffort = existing.effort || model?.defaultReasoningEffort || catalog?.defaultEffort || '';
  const effort = efforts.length ? (efforts.some(item => item.reasoningEffort === desiredEffort) ? desiredEffort : model?.defaultReasoningEffort || efforts[0]?.reasoningEffort || '') : '';
  const permission = catalog?.permissions?.some(item => item.id === existing.permission) ? existing.permission : '';
  quickCreatingThread = true;
  try {
    const runtime = await api('/api/runtime');
    if (runtime.threadOwnershipRevision !== 1) throw new Error('该电脑后台尚未加载双端新建修复，请先更新远程服务。');
    const body = {
      deviceId,
      cwd,
      executionMode: 'desktop',
      ...(catalogProject ? { projectId: catalogProject.id } : {}),
      ...(model?.model ? { model: model.model } : {}),
      ...(effort ? { effort } : {}),
      ...(permission ? { permission } : {})
    };
    const id = requestId();
    const result = await api('/api/sessions', { method: 'POST', body: JSON.stringify({ ...body, requestId: id }) });
    drafts.set(result.session.id, { text: '', attachments: [] });
    state.draftNewThread = null;
    state.restoreSessionId = null;
    state.sessions = state.sessions.filter(item => item.id !== result.session.id);
    state.sessions.unshift(result.session);
    state.activeSessionId = result.session.id;
    state.activeProjectId = sessionProjectId(result.session);
    state.selectedDeviceId = result.session.deviceId;
    try { safeStorageSet('codex-relay-active-session', state.activeSessionId); } catch {}
    closeMobileNavigation();
    render();
    requestAnimationFrame(() => $('promptInput')?.focus?.());
    return result.session;
  } finally {
    quickCreatingThread = false;
  }
}
function openNewThreadFlow(event = null) {
  closeMobileNavigation();
  closeComposerPopovers();
  const rawProjectId = state.codexProjectFilter || sessionProjectId(activeSession()) || state.activeProjectId || '';
  const knownProjects = typeof newThreadPaletteProjects === 'function' ? newThreadPaletteProjects() : [];
  const currentProjectId = rawProjectId && (!knownProjects.length || knownProjects.some(p => p.id === rawProjectId)) ? rawProjectId : '';
  if (!event?.shiftKey && currentProjectId && !state.draftNewThread) {
    try { enterDraftNewThread(currentProjectId); }
    catch (error) { showComposeNotice(error?.message || '进入草稿对话失败', true); }
    return;
  }
  if (codexNewThreadPalette) {
    requestCatalog(newTaskDeviceId());
    codexNewThreadPalette.open();
    return;
  }
  openModal();
}

$('newTaskBtn').onclick = event => openNewThreadFlow(event); $('closeModalBtn').onclick = closeModal; $('cancelTaskBtn').onclick = closeModal; $('createTaskBtn').onclick = createTask; $('sendBtn').onclick = sendTurn;
contextTools=new ContextTools({api,session:activeSession,sessions:()=>state.sessions,drafts,save:saveDraft,render:renderComposer,sync:syncHtml});
setupPerformanceSettings({api,getDevice:()=>device(state.selectedDeviceId),onDevice:item=>applyEvent({type:'device',...item}),closeNavigation:closeMobileNavigation});
setupMaintenance({api,onRecovered:()=>{connectStream();ensureSessionHistory(activeSession());}});
setupSessionSearch();
$('nextPendingSidebar').onclick=$('nextPendingBtn').onclick=openNextPending;
$('exitPendingModeBtn').onclick=()=>{state.pendingMode=false;state.unreadVisit=null;renderPendingNavigation();};
setupTaskNotices();
backgroundNotices=setupBackgroundNotices({api});
$('manageModelsBtn').onclick=openModelManagement;
for(const id of ['closeModelManagementBtn','cancelModelsBtn'])$(id).onclick=()=>$('modelManagementModal').classList.add('hidden');
$('saveModelsBtn').onclick=saveModelManagement;
$('refreshModelsBtn').onclick=refreshModelManagement;
$('composerActivity').onclick = openUsage;
$('usageSpeedSummary').onclick = openUsage;
$('usageOpenBtn').onclick = openUsage;
$('closeUsageBtn').onclick = ()=>$('usageModal').classList.add('hidden');
$('refreshUsageBtn').onclick = refreshUsage;
$('usageModal').onclick = event=>{if(event.target === $('usageModal'))$('usageModal').classList.add('hidden');};
$('usageContent')?.addEventListener('change',async event=>{
  if(event.target.id!=='usageAutoResumeGlobal')return;
  const checked=event.target.checked;
  $('usageError').textContent='';
  try{
    const res=await api('/api/limit-recovery/settings',{method:'PATCH',body:JSON.stringify({autoResume:checked})});
    state.limitRecoverySettings={autoResume:Boolean(res.autoResume)};
    renderUsage();
  }catch(error){
    event.target.checked=!checked;
    $('usageError').textContent=error.message;
  }
});
$('usageContent')?.addEventListener('click',async event=>{
  const session=activeSession();if(!session)return;
  const winBtn=event.target.closest('[data-usage-lr-window]');
  const cancelBtn=event.target.closest('[data-usage-lr-cancel]');
  if(!winBtn&&!cancelBtn)return;
  $('usageError').textContent='';
  try{
    const body=cancelBtn?{enabled:false}:{enabled:true,windowMinutes:Number(winBtn.dataset.usageLrWindow)};
    const res=await api(`/api/sessions/${encodeURIComponent(session.id)}/limit-recovery`,{method:'POST',body:JSON.stringify(body)});
    if(res.session)applyEvent({type:'session',...res.session});
    renderUsage();renderLimitRecoveryBanner(activeSession());renderCodexFlatFeed({animate:false});
  }catch(error){$('usageError').textContent=error.message;}
});
$('codexLimitBanner')?.addEventListener('click',async event=>{
  const session=activeSession();if(!session)return;
  if(event.target.closest('[data-lr-continue]')){void sendQuickContinueCodex('额度已重置，请从上次中断处继续未完成的工作。');return;}
  const toggleBtn=event.target.closest('[data-lr-toggle]');
  if(!toggleBtn)return;
  toggleBtn.disabled=true;$('composeError').textContent='';
  try{
    const res=await api(`/api/sessions/${encodeURIComponent(session.id)}/limit-recovery`,{method:'POST',body:JSON.stringify({enabled:toggleBtn.dataset.lrToggle==='true'})});
    if(res.session)applyEvent({type:'session',...res.session});
    renderLimitRecoveryBanner(activeSession());renderUsage();renderCodexFlatFeed({animate:false});
  }catch(error){$('composeError').textContent=error.message;toggleBtn.disabled=false;}
});
$('historyUsageOpenBtn').onclick = openHistoryUsage;
$('closeHistoryUsageBtn').onclick = ()=>$('historyUsageModal').classList.add('hidden');
$('refreshHistoryUsageBtn').onclick = refreshHistoryPanel;
$('historyUsagePreset').onchange=selectHistoricalPreset;
for(const btn of document.querySelectorAll('[data-usage-preset]')){
  btn.onclick=()=>{
    const preset=btn.dataset.usagePreset;
    $('historyUsagePreset').value=preset;
    if(preset==='custom'){
      state.historyUsageFilter.preset='custom';
      $('historyUsageCustom').hidden=false;
      $('historyUsageRangeError').textContent='';
      renderUsage();
      return;
    }
    selectHistoricalPreset();
  };
}
if($('historySwitchToQuotaBtn'))$('historySwitchToQuotaBtn').onclick=openUsage;
bindHistoryUsageInteractions($('historyUsageContent'),{onBreakdownTabChange:tab=>{state.historyUsageBreakdownTab=tab;renderUsage();}});
$('historyUsageStart').value=state.historyUsageFilter.start;$('historyUsageEnd').value=state.historyUsageFilter.end;
$('historyUsageFilters').onsubmit=applyHistoricalDates;
$('historyUsageModal').onclick = event=>{if(event.target === $('historyUsageModal'))$('historyUsageModal').classList.add('hidden');};
$('syncBtn').onclick = async () => { const deviceId = state.selectedDeviceId || 'local'; const button = $('syncBtn'); button.disabled = true; button.classList.add('is-spinning'); button.title = '正在同步项目和对话…'; try { await api(`/api/devices/${encodeURIComponent(deviceId)}/sync`, { method:'POST', body:'{}' }); $('connectionNote').textContent = '正在同步 Codex 线程…'; } catch (error) { $('connectionNote').textContent = error.message; $('connectionNote').style.color = 'var(--red)'; } finally { setTimeout(() => { button.disabled = false; button.classList.remove('is-spinning'); button.title = '同步项目和对话'; }, 1200); } };
$('promptInput').addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'v') {
    forceInlinePasteUntil = Date.now() + 800;
    return;
  }
  if (codexSlashState.open && !event.isComposing) {
    if (event.key === 'ArrowDown') { event.preventDefault(); codexSlashState.activeIndex = (codexSlashState.activeIndex + 1) % codexSlashState.items.length; renderCodexSlashMenu(); return; }
    if (event.key === 'ArrowUp') { event.preventDefault(); codexSlashState.activeIndex = (codexSlashState.activeIndex - 1 + codexSlashState.items.length) % codexSlashState.items.length; renderCodexSlashMenu(); return; }
    if (event.key === 'Escape') { event.preventDefault(); closeCodexSlashMenu(); return; }
    if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); executeCodexSlashItem(codexSlashState.items[codexSlashState.activeIndex]); return; }
  }
  if (!event.isComposing && event.keyCode !== 229 && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && !activeDockedQuestion) {
    const input = $('promptInput');
    if (event.key === 'ArrowUp') {
      const atFirstLine = input.selectionStart === input.selectionEnd && !input.value.slice(0, input.selectionStart).includes('\n');
      if (atFirstLine || (promptHistoryNav.isActive() && input.selectionStart === 0)) {
        const prev = promptHistoryNav.stepUp(input.value);
        if (prev !== null) {
          event.preventDefault();
          input.value = prev;
          input.setSelectionRange?.(0, 0);
          saveDraft();autoResizePrompt();syncCodexStopSendVisibility();renderPromptSuggestion();
          return;
        }
      }
    } else if (event.key === 'ArrowDown' && promptHistoryNav.isActive()) {
      const atLastLine = input.selectionStart === input.selectionEnd && !input.value.slice(input.selectionEnd).includes('\n');
      if (atLastLine || input.selectionStart === input.value.length) {
        const next = promptHistoryNav.stepDown();
        if (next !== null) {
          event.preventDefault();
          input.value = next;
          input.setSelectionRange?.(next.length, next.length);
          saveDraft();autoResizePrompt();syncCodexStopSendVisibility();renderPromptSuggestion();
          return;
        }
      }
    }
  }
  if (!event.isComposing && event.keyCode !== 229 && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && $('promptInput').value === '') {
    if (event.key === 'Tab' || event.key === 'ArrowRight') {
      if (acceptPromptSuggestion()) { event.preventDefault(); return; }
    }
    if (event.key === ' ' && (isMobileLayout() || window.matchMedia?.('(pointer: coarse)')?.matches)) {
      if (acceptPromptSuggestion()) { event.preventDefault(); return; }
    }
    if (event.key === 'Escape') {
      if (dismissPromptSuggestion()) { event.preventDefault(); return; }
    }
  }
  if (event.key === 'Enter' && !event.shiftKey && !isMobileLayout() && !event.isComposing) {
    event.preventDefault();
    if (activeDockedQuestion) { void advanceOrSubmitDockedQuestion(); return; }
    sendTurn();
  }
});
$('promptInput').addEventListener('focus',()=>{promptInputFocused=true;updateDockedQuestionKeyHints();});
$('promptInput').addEventListener('blur',()=>{promptInputFocused=false;updateDockedQuestionKeyHints();syncComposerDockHeight({allowShrink:true});});
ensureComposerDockObserver();
$('promptInput').addEventListener('input',()=>{
  if(activeDockedQuestion){
    const {item,questions}=activeDockedQuestion;
    const stepState=questionStepState.get(item.id)||{index:0,collapsed:false};
    const stepIdx=Math.max(0,Math.min(questions.length-1,Number(stepState.index)||0));
    const q=questions[stepIdx];
    const c=questionCustomTextDrafts.get(item.id)||{};
    c[q.id]=$('promptInput').value;
    questionCustomTextDrafts.set(item.id,c);
    const hasCustom=Boolean($('promptInput').value.trim());
    const tray=$('composerQuestionTray');
    if(tray){
      for(const btn of tray.querySelectorAll('.cqt-option')){
        btn.classList.toggle('is-dimmed',hasCustom);
        if(hasCustom){btn.classList.remove('is-selected');btn.setAttribute('aria-pressed','false');}
        else{
          const isSel=(questionDrafts.get(item.id)||{})[q.id]===btn.dataset.cqtAnswer;
          btn.classList.toggle('is-selected',isSel);
          btn.setAttribute('aria-pressed',String(isSel));
        }
      }
    }
    syncDockedQuestionSubmitState();
  }
  promptHistoryNav.reset();
  saveDraft();autoResizePrompt();updateCodexSlashMenu();syncCodexStopSendVisibility();renderPromptSuggestion();
});
$('composerQuestionTray')?.addEventListener('click',event=>{
  const collapseBtn=event.target.closest('[data-cqt-collapse]');
  if(collapseBtn&&activeDockedQuestion){
    const id=activeDockedQuestion.item.id;
    const cur=questionStepState.get(id)||{index:0,collapsed:false};
    questionStepState.set(id,{...cur,collapsed:!cur.collapsed});
    renderComposerQuestionTray(activeSession(),activeDockedQuestion);
    return;
  }
  const optBtn=event.target.closest('[data-cqt-opt]');
  if(optBtn)selectDockedQuestionOption(Number(optBtn.dataset.cqtOpt));
});
$('composerQuestionPrevBtn')?.addEventListener('click',()=>stepDockedQuestion(-1));
$('composerQuestionSubmitBtn')?.addEventListener('click',()=>{void advanceOrSubmitDockedQuestion();});
document.addEventListener('keydown',event=>{
  if(!activeDockedQuestion||inspectorModeRef==='t3'||event.isComposing||event.ctrlKey||event.metaKey||event.shiftKey)return;
  if(!/^[1-9]$/.test(event.key))return;
  const activeEl=document.activeElement;
  const isTyping=Boolean(activeEl&&(activeEl.tagName==='INPUT'||activeEl.tagName==='TEXTAREA'||activeEl.isContentEditable));
  // When typing in an input, NEVER swallow bare 1-9; require Alt+1..9!
  if(isTyping&&!event.altKey)return;
  if(!isTyping&&event.altKey)return;
  const idx=Number(event.key)-1;
  if(selectDockedQuestionOption(idx))event.preventDefault();
});
$('promptSuggestionAcceptBtn')?.addEventListener('pointerdown',event=>{event.preventDefault();});
$('promptSuggestionAcceptBtn')?.addEventListener('click',event=>{event.preventDefault();acceptPromptSuggestion();});
$('codexSlashMenu')?.addEventListener('click',event=>{
  const btn=event.target.closest('[data-codex-slash-idx]');
  if(btn)executeCodexSlashItem(codexSlashState.items[Number(btn.dataset.codexSlashIdx)]);
});
$('codexPlusBtn')?.addEventListener('click',()=>{
  const menu=$('codexPlusMenu');
  if(!menu)return;
  const opening=menu.classList.contains('hidden');
  closeComposerPopovers();
  if(opening){menu.classList.remove('hidden');$('codexPlusBtn').setAttribute('aria-expanded','true');}
});
$('codexPlusMenu')?.addEventListener('click',event=>{
  if(event.target.closest('#attachBtn,#contextToolsBtn,#goalToolsBtn'))closeComposerPopovers();
});
$('checkSendBtn').onclick=()=>reconcileDelivery(composerSessionId);
$('releaseSendBtn').onclick=()=>{drafts.clearPending(composerSessionId);pendingSends.delete(composerSessionId);$('composeError').textContent='输入已保留，可重新发送。';renderComposer();};
$('interruptBtn').onclick = async () => { const session = activeSession(); if (!session) return; $('interruptBtn').disabled=true; try {await api(`/api/sessions/${session.id}/interrupt`, { method:'POST', body:JSON.stringify({turnId:session.activeTurnId}) });} catch(error){$('composeError').textContent=error.message;render();} };
$('manageProjectsBtn').onclick = openProjects; $('closeProjectsBtn').onclick = $('cancelProjectsBtn').onclick = closeProjects; $('saveProjectsBtn').onclick = saveProjects;
$('deviceSettingsBtn').onclick=openDeviceSettings;$('deviceSettingsForm').onsubmit=saveDeviceSettings;
for(const id of ['closeDeviceSettingsBtn','cancelDeviceSettingsBtn'])$(id).onclick=()=>$('deviceSettingsModal').classList.add('hidden');
$('modelSelect').onchange = () => { $('effortSelect').value=''; saveChoices(); renderComposer(); };
$('effortSelect').onchange = $('permissionSelect').onchange = saveChoices;
$('newTaskProject').onchange = renderNewTaskDirectory;
if($('newTaskExecutor'))$('newTaskExecutor').onchange=renderNewTaskSettings;
$('modelBtn').onclick = () => toggleComposerPopover('model'); $('permissionBtn').onclick = () => toggleComposerPopover('permission');
$('fastModeBtn').onclick = () => {
  const session=activeSession();
  // Do not turn Fast into a device default while the active conversation is changing.
  if (!session) return;
  const deviceId=session.deviceId;
  const current=effectiveSettings(state.catalogs.get(deviceId),session,choicesFor(session.id),{nativeFast:Boolean(device(deviceId)?.nativeDesktop?.connected)});
  if (!current.fastAvailable || current.fastReadOnly) return;
  const choices={...choicesFor(),model:current.model.model,effort:current.effort,serviceTier:current.fast ? 'default' : current.fastTier.id};
  state.sessionsChoices[session.id]=choices; renderSelectors('',deviceId,choices); saveChoices(); renderComposer();
};
const applyCodexEffort=effort=>{
  const deviceId=activeSession()?.deviceId || state.selectedDeviceId;
  const current=effectiveSettings(state.catalogs.get(deviceId),activeSession() || {},choicesFor());
  if(!current.model||!effort)return;
  if(effort!=='persistent')lastNonPersistentEffort=effort;
  renderSelectors('',deviceId,{...choicesFor(),model:current.model.model,effort});
  saveChoices();renderComposer();
};
$('modelListBtn').onclick = () => {
  codexModelSearchQuery='';
  if($('codexModelSearch'))$('codexModelSearch').value='';
  showModelList(true);
  if($('codexModelSearch'))$('codexModelSearch').focus();
  else $('modelOptions').querySelector('button[aria-checked="true"]')?.focus();
};
$('codexModelSearch')?.addEventListener('input',event=>{
  codexModelSearchQuery=event.target.value;
  renderComposer();
});
$('modelBackBtn').onclick = () => { showModelList(false); $('modelListBtn').focus(); };
$('resetModelBtn').onclick = () => {
  const session=activeSession(),key=session?.id || settingsKey();
  const prev={...(state.sessionsChoices[key]||{})};
  delete prev.model;delete prev.effort;delete prev.serviceTier;
  state.sessionsChoices[key]=prev;
  try{safeStorageSet('codex-relay-send-options',JSON.stringify(state.sessionsChoices));}catch{}
  renderComposer();
};
$('effortSlider').oninput = event => {
  const deviceId=activeSession()?.deviceId || state.selectedDeviceId;
  const current=effectiveSettings(state.catalogs.get(deviceId),activeSession() || {},choicesFor());
  const sliderEfforts=current.efforts.filter(item=>item.reasoningEffort!=='persistent');
  const effort=sliderEfforts[Number(event.target.value)]?.reasoningEffort;
  applyCodexEffort(effort);
};
$('effortSlider').onclick = event => {
  const deviceId=activeSession()?.deviceId || state.selectedDeviceId;
  const current=effectiveSettings(state.catalogs.get(deviceId),activeSession() || {},choicesFor());
  if(current.effort!=='persistent')return;
  const sliderEfforts=current.efforts.filter(item=>item.reasoningEffort!=='persistent');
  const effort=sliderEfforts[Number(event.target.value)]?.reasoningEffort;
  applyCodexEffort(effort);
};
$('persistentEffortBtn')?.addEventListener('click',()=>{
  const deviceId=activeSession()?.deviceId || state.selectedDeviceId;
  const current=effectiveSettings(state.catalogs.get(deviceId),activeSession() || {},choicesFor());
  if(!current.efforts.some(item=>item.reasoningEffort==='persistent'))return;
  const sliderEfforts=current.efforts.filter(item=>item.reasoningEffort!=='persistent');
  if(current.effort==='persistent'){
    const fallback=sliderEfforts.some(i=>i.reasoningEffort===lastNonPersistentEffort)?lastNonPersistentEffort:(current.model?.defaultReasoningEffort!=='persistent'&&sliderEfforts.some(i=>i.reasoningEffort===current.model?.defaultReasoningEffort)?current.model.defaultReasoningEffort:sliderEfforts.at(-1)?.reasoningEffort);
    applyCodexEffort(fallback);
  }else{
    applyCodexEffort('persistent');
  }
});
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('.composer-control') && !event.target.closest('#codexSlashMenu')) closeComposerPopovers();
  if (approvalOverflowOpenKey && !event.target.closest('.t3-approval-more-wrap')) {
    approvalOverflowOpenKey = null;
    const moreMenu = $('approvalSlot')?.querySelector('.t3-approval-more-menu');
    const moreBtn = $('approvalSlot')?.querySelector('[data-approval-more]');
    moreMenu?.classList.add('hidden');
    moreBtn?.setAttribute('aria-expanded', 'false');
  }
});
for (const menu of [$('modelOptions'),$('permissionMenu')]) menu.addEventListener('keydown', event => { const buttons=[...menu.querySelectorAll('button')]; const index=buttons.indexOf(document.activeElement); const next=event.key==='ArrowDown' ? (index+1)%buttons.length : event.key==='ArrowUp' ? (index-1+buttons.length)%buttons.length : event.key==='Home' ? 0 : event.key==='End' ? buttons.length-1 : -1; if (next>=0) { event.preventDefault(); buttons[next]?.focus(); } });
$('newModelSelect').onchange = () => saveNewTaskChoices(true);
$('newEffortSelect').onchange = $('newPermissionSelect').onchange = () => saveNewTaskChoices();
$('attachBtn').onclick = () => $('imageInput').click(); $('imageInput').onchange = () => addImages([...$('imageInput').files]);
$('promptInput').addEventListener('paste', event => {
  const files = [...(event.clipboardData?.items || [])].filter(item=>item.kind==='file' && item.type.startsWith('image/')).map(item=>item.getAsFile()).filter(Boolean);
  if (files.length) { event.preventDefault(); addImages(files); return; }
  if (Date.now() <= forceInlinePasteUntil) { forceInlinePasteUntil = 0; return; }
  const plain = event.clipboardData?.getData?.('text/plain') || '';
  if (shouldFoldLargePaste(plain)) {
    event.preventDefault();
    const name = nextPastedTextName(state.pastedTexts.map(item => item.name));
    state.pastedTexts = [...state.pastedTexts, { id: requestId(), name, text: plain }];
    promptHistoryNav.reset();
    saveDraft();
    renderComposer();
  }
});
{
  const dropZone = document.querySelector('.conversation');
  const dropOverlay = $('codexDropOverlay');
  let conversationDragDepth = 0;
  const eventHasDraggedFiles = event => Boolean(event?.dataTransfer?.types && [...event.dataTransfer.types].includes('Files'));
  const setDropOverlayVisible = visible => {
    dropOverlay?.classList?.toggle('hidden', !visible);
    dropZone?.classList?.toggle('is-drag-active', visible);
    $('composer')?.classList?.toggle('drag-over', visible);
  };
  const resetDropOverlay = () => {
    conversationDragDepth = 0;
    setDropOverlayVisible(false);
  };
  if (dropZone) {
    dropZone.addEventListener('dragenter', event => {
      if (!eventHasDraggedFiles(event)) return;
      event.preventDefault();
      conversationDragDepth++;
      setDropOverlayVisible(true);
    });
    dropZone.addEventListener('dragover', event => {
      if (!eventHasDraggedFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      setDropOverlayVisible(true);
    });
    dropZone.addEventListener('dragleave', event => {
      if (conversationDragDepth > 0) conversationDragDepth--;
      if (conversationDragDepth === 0 || !event.relatedTarget || !dropZone.contains(event.relatedTarget)) resetDropOverlay();
    });
    dropZone.addEventListener('drop', event => {
      if (!eventHasDraggedFiles(event) && !event.dataTransfer?.files?.length) { resetDropOverlay(); return; }
      event.preventDefault();
      resetDropOverlay();
      const files = [...(event.dataTransfer?.files || [])];
      const imageFiles = files.filter(file => file?.type?.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(file?.name || ''));
      if (imageFiles.length) addImages(imageFiles);
      else if (files.length && $('composeError')) $('composeError').textContent = '暂仅支持拖拽图片文件（PNG / JPG / WebP / GIF）。';
    });
  }
  window.addEventListener('dragend', resetDropOverlay);
  window.addEventListener('blur', resetDropOverlay);
}
window.addEventListener('keydown', event => { if (event.key === 'Escape') { const trigger=!$('modelPopover').classList.contains('hidden') ? $('modelBtn') : !$('permissionMenu').classList.contains('hidden') ? $('permissionBtn') : null; closeComposerPopovers(); if (approvalOverflowOpenKey) { approvalOverflowOpenKey = null; const m = $('approvalSlot')?.querySelector('.t3-approval-more-menu'); const b = $('approvalSlot')?.querySelector('[data-approval-more]'); m?.classList.add('hidden'); b?.setAttribute('aria-expanded', 'false'); b?.focus?.(); } trigger?.focus(); closeModal(); closePastedTextModal(); $('projectModal').classList.add('hidden'); $('usageModal').classList.add('hidden'); $('historyUsageModal').classList.add('hidden'); $('healthModal').classList.add('hidden'); } });

function reconcileStoredPermissions(sessionList) {
  let clearedAny = false;
  for (const s of sessionList || []) {
    const savedChoice = state.sessionsChoices?.[s.id];
    if (!savedChoice || !Object.hasOwn(savedChoice, 'permission')) continue;
    const desktopOwned = s.executionOwner === 'desktop' || (s.source === 'imported' && s.executionOwner !== 'runner');
    if (s.nativePermission && (savedChoice.permission === s.nativePermission || (desktopOwned && !sessionPermissionDirty.has(s.id)))) {
      delete savedChoice.permission;
      sessionPermissionDirty.delete(s.id);
      clearedAny = true;
    }
  }
  if (clearedAny) { try { safeStorageSet('codex-relay-send-options', JSON.stringify(state.sessionsChoices)); } catch {} }
}

async function boot() {
  const earlyBoot = typeof window !== 'undefined' ? window.__earlyBoot : null;
  if (typeof window !== 'undefined') window.__earlyBoot = null;
  const bootstrapPromise = (earlyBoot ? earlyBoot.then(d => d || api('/api/bootstrap')) : api('/api/bootstrap'))
    .then(value => ({ ok: true, value }), error => ({ ok: false, error }));
  if(!state.resumeAttempted){
    state.resumeAttempted=true;
    try{
      const cachePromise = resumeCache.read().then(preview => ({ source: 'cache', preview })).catch(() => ({ source: 'cache', preview: null }));
      const first = await Promise.race([bootstrapPromise.then(res => ({ source: 'boot', res })), cachePromise]);
      if (first.source === 'cache' && first.preview?.sessions?.length) {
        restoredPreview = first.preview;
        state.restoringPreview=true;state.sessions=restoredPreview.sessions;
        state.activeSessionId=state.sessions.some(s=>s.id===state.restoreSessionId)?state.restoreSessionId:restoredPreview.activeId;
        if(!activeSession())state.activeSessionId=state.sessions[0].id;
        state.selectedDeviceId=activeSession().deviceId;
        state.devices=[...new Set(state.sessions.map(s=>s.deviceId))].map(id=>({id,name:'执行电脑',online:false,nativeDesktop:{connected:false}}));
        timelineViewport.positions=new Map(Object.entries(restoredPreview.positions || {}));state.activeProjectId=sessionProjectId(activeSession());render();
      }
    }catch{/* Local previews never prevent a normal online launch. */}
  }
  try {
    const bootResult = await bootstrapPromise;
    if (!bootResult.ok) throw bootResult.error;
    const initial = bootResult.value;
    if (!await checkAccess(initial.access)) { state.accessRequired=true;restoredPreview=null;resumeCache.clear();liveConnection.block();return; }
    state.accessRequired=false;liveConnection.blocked=false;
    applyPrivacyMode(Boolean(initial.access?.privacyMode));
    const previews=state.privacyMode ? new Map() : new Map((restoredPreview?.sessions || []).map(s=>[s.id,s]));
    state.devices=initial.devices;
    for(const item of state.devices)projectOrder.restore(item.id,item.projectOrder);
    state.sessions=initial.sessions.map(session=>{
      const preview=previews.get(session.id);return preview?{...session,events:preview.events,cachedPreview:true,loadedHistoryVersion:null}:session;
    });reconcileStoredPermissions(state.sessions);
    for (const s of state.sessions) {
      if (s.snoozeWokeAt) seenSnoozeWokeAt.set(s.id, Number(s.snoozeWokeAt) || 0);
    }
    state.projects=initial.projects;state.restoringPreview=false;restoredPreview=null;restoreReceiptOwners();
    state.usages=new Map((initial.usages || []).map(usage=>[usage.deviceId,usage]));state.historicalUsages=new Map((initial.historicalUsages || []).map(usage=>[usage.deviceId,usage]));
    if (initial.limitRecoverySettings) state.limitRecoverySettings = { autoResume: Boolean(initial.limitRecoverySettings.autoResume) };
    if (typeof initial.promptSuggestionsEnabled === 'boolean') {
      state.promptSuggestionsEnabled = initial.promptSuggestionsEnabled;
      try { safeStorageSet('codex-relay-prompt-suggestions', String(state.promptSuggestionsEnabled)); } catch {}
    }
    syncPromptSuggestionsToggle();
    for (const s of state.sessions) {
      if (s.promptSuggestion?.text) state.promptSuggestions.set(s.id, { turnId: s.promptSuggestion.turnId || null, text: s.promptSuggestion.text });
    }
    if (state.restoreSessionId && state.sessions.some(s=>s.id===state.restoreSessionId)) {
      state.activeSessionId=state.restoreSessionId;
      state.restoreSessionId=null;
    } else if (activeSession()) state.restoreSessionId=null; else state.activeSessionId=state.sessions[0]?.id || null;
    state.selectedDeviceId=activeSession()?.deviceId || state.devices[0]?.id || '';
    state.activeProjectId=sessionProjectId(activeSession());render();
    connectStream({skipInitialSnapshot:true});for(const item of state.devices)directConnections.ensure(item);Promise.resolve(ensureSessionHistory(activeSession())).finally(()=>schedulePromptSuggestionFetch(activeSession()));requestCatalog(state.selectedDeviceId);historyPreloader.visit(state.activeSessionId);
    if(!initial.historicalUsages?.some(u=>u.deviceId===state.selectedDeviceId && u.status==='ready')){
      setTimeout(()=>{if(!state.accessRequired)refreshHistoricalUsage();},15000);
    }
  }
  catch (error) { $('connectionNote').textContent = error.message; $('connectionNote').style.color = 'var(--red)';connectStream(); }
}
setInterval(()=>{if(!state.accessRequired)for(const item of state.devices)directConnections.ensure(item);},30_000);
setInterval(()=>{if(!state.accessRequired && !document.hidden && navigator.onLine)refreshHistoricalUsage();},600_000);
$('messages').addEventListener('toggle', event => {
  const detail = event.target;
  const key = detail.dataset?.detailKey;
  if (!key || !detail.isConnected) return;
  if (key.endsWith(':live-work') || key.endsWith(':plan') || key.endsWith(':live-plan')) {
    if (detail.open) state.closedLiveWorkKeys.delete(key); else state.closedLiveWorkKeys.add(key);
    return;
  }
  if (detail.open) {
    state.openDetailKeys.add(key);
    const deferredTurnId = detail.dataset.deferredTurnId;
    if (deferredTurnId && state.activeSessionId) {
      void loadDeferredTurnEvents(state.activeSessionId, deferredTurnId);
    }
    const itemId = detail.dataset.itemId;
    if (itemId && state.activeSessionId) {
      const it = state.views.get(state.activeSessionId)?.timelineById?.get(itemId);
      if ((it?.outputDeferred && !it.aggregatedOutput && !it.output) || it?.commandDeferred) void loadDeferredItemOutput(state.activeSessionId, itemId);
    }
  } else state.openDetailKeys.delete(key);
  scheduleRender();
}, true);
$('messages').addEventListener('scroll',maybeMarkSessionRead,{passive:true});
$('messages').addEventListener('scroll',maybeLoadEarlierHistory,{passive:true});
$('messages').addEventListener('click',event=>{
  const copyPathBtn=event.target.closest('[data-copy-path]');
  if(copyPathBtn){
    const pathVal=copyPathBtn.dataset.copyPath||'';
    if(pathVal&&navigator.clipboard?.writeText){
      navigator.clipboard.writeText(pathVal).then(()=>{
        copyPathBtn.classList.add('is-copied');
        const origTitle=copyPathBtn.title;
        copyPathBtn.title='已复制路径';
        setTimeout(()=>{copyPathBtn.classList.remove('is-copied');copyPathBtn.title=origTitle;},1400);
      }).catch(()=>{});
    }
    return;
  }
  const wrapCodeBtn=event.target.closest('[data-toggle-code-wrap]');
  if(wrapCodeBtn){
    const block=wrapCodeBtn.closest('.chat-markdown-codeblock');
    if(block){
      const globalWrap=document.body.classList.contains('codex-code-wrap');
      const currentlyWrapped=block.classList.contains('is-wrapped')||(globalWrap&&!block.classList.contains('is-unwrapped'));
      const nextWrapped=!currentlyWrapped;
      block.classList.toggle('is-wrapped',nextWrapped);
      block.classList.toggle('is-unwrapped',!nextWrapped);
      wrapCodeBtn.classList.toggle('is-active',nextWrapped);
      wrapCodeBtn.setAttribute('aria-pressed',String(nextWrapped));
    }
    return;
  }
  const copyCodeBtn=event.target.closest('[data-copy-code]');
  if(copyCodeBtn){
    const codeText=copyCodeBtn.closest('.chat-markdown-codeblock')?.querySelector('pre code')?.textContent||'';
    if(codeText&&navigator.clipboard?.writeText){
      navigator.clipboard.writeText(codeText).then(()=>{
        copyCodeBtn.textContent='已复制';
        copyCodeBtn.classList.add('is-copied');
        setTimeout(()=>{copyCodeBtn.textContent='复制';copyCodeBtn.classList.remove('is-copied');},1400);
      }).catch(()=>{});
    }
    return;
  }
  if(event.target.closest('[data-continue-turn]')){void sendQuickContinueCodex();return;}
  const thumbLink=event.target.closest('a.media-thumbnail[data-lightbox-open]');
  if(thumbLink && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button===0){
    const card=thumbLink.closest('.media-card');
    if(card && !card.classList.contains('is-failed')){
      event.preventDefault();
      const grid=thumbLink.closest('.message-images');
      const anchors=grid
        ? [...grid.querySelectorAll('a.media-thumbnail[data-lightbox-open]')].filter(a=>!a.closest('.media-card')?.classList.contains('is-failed'))
        : [thumbLink];
      const items=anchors.map(a=>({url:a.getAttribute('href')||'',name:a.dataset.imgName||'图片'})).filter(x=>x.url);
      const startIndex=Math.max(0,anchors.indexOf(thumbLink));
      if(items.length)openImageLightbox(items,startIndex);
      return;
    }
  }
  const imageToggle=event.target.closest('[data-images-toggle]');
  if(imageToggle){toggleImages(imageToggle.dataset.imagesToggle);return;}
  const mediaButton=event.target.closest('[data-media-action]');
  if(mediaButton){const card=mediaButton.closest('[data-media-key]');if(card)mediaCards.activate(card.dataset.mediaKey,mediaButton.dataset.mediaAction,card);return;}
  const button=event.target.closest('[data-more-process]');if(!button)return;
  const key=button.dataset.moreProcess;state.processLimits.set(key,(state.processLimits.get(key) || 200)+200);
  while(state.processLimits.size>1000)state.processLimits.delete(state.processLimits.keys().next().value);
  scheduleRender();
});
document.addEventListener('click',maybeMarkSessionRead);
window.addEventListener('focus',maybeMarkSessionRead);
window.addEventListener('keydown',event=>{if(event.key==='Escape')$('modelManagementModal').classList.add('hidden');});
setupAccess(boot);
setupPaneLayout();
function syncViewportHeight() {
  const viewport=window.visualViewport;
  if (isMobileLayout() && viewport) document.documentElement.style.setProperty('--app-height',`${Math.round(viewport.height)}px`);
  else document.documentElement.style.removeProperty('--app-height');
}
window.visualViewport?.addEventListener('resize',syncViewportHeight);
window.addEventListener('resize',()=>{syncViewportHeight();if(!isMobileLayout())closeMobileNavigation();});
document.addEventListener('visibilitychange',()=>{saveDraft();if(!document.hidden && navigator.onLine){resumeStream();maybeMarkSessionRead();historyPreloader.schedule();}});
window.addEventListener('pageshow',event=>{if(event.persisted && navigator.onLine)resumeStream();});
window.addEventListener('online',resumeStream);
window.addEventListener('offline',()=>{saveDraft();liveConnection.offline();});
window.addEventListener('pagehide',()=>{saveDraft();saveResumePreview();liveConnection.offline();});
setInterval(()=>{if(!document.hidden && navigator.onLine)liveConnection.check();},5000);
syncViewportHeight();
latestNavigation=new LatestNavigation($('messages'),$('jumpLatestBtn'));
setupMobileLayout();
setupAppInstall({saveDraft});
$('clearResumeBtn').onclick=async()=>{clearTimeout(resumeSaveTimer);await resumeCache.clear();$('installHint').textContent='已清除本机文字预览。之后使用时会重新保存最近对话。';};
if($('privacyWipeBtn'))$('privacyWipeBtn').onclick=()=>{void wipeAndLogoutPrivacyMode();};
if($('privacyModeBtn'))$('privacyModeBtn').onclick=()=>{void wipeAndLogoutPrivacyMode();};
document.addEventListener('visibilitychange',()=>{if(document.hidden)saveResumePreview();});
document.addEventListener('keydown',event=>{if(event.key==='Escape')$('installModal').classList.add('hidden');});
function refreshSnoozeCountdowns(){
  const now=Date.now();
  for(const node of document.querySelectorAll('.t3-snooze-pill')){
    const rawUntil=node.dataset.snoozeUntil;
    const label=formatSnoozeCountdownZh({until:rawUntil?Number(rawUntil):null,mode:node.dataset.snoozeMode||''},now);
    const target=node.querySelector('.t3-snooze-text');
    if(target && label && target.textContent!==label)target.textContent=label;
  }
}
setInterval(refreshProcessingTimes,1000);
setInterval(refreshSnoozeCountdowns,30_000);
setupServiceHealth(api);
setupThreadOwnership({api,session:activeSession});
$('newTaskExecutionMode').onchange=renderNewTaskExecution;
setupConnectors(api);
setupComputerEntries({beforeNavigate:saveDraft,shareAddress:()=>api('/api/phone')});
const addCodexCitation = (item, { sendNow = false, keepFocus = false } = {}) => {
  const session = activeSession();
  if (!session) return null;
  const list = [...(codexCitationsBySession.get(session.id) || [])];
  const entry = {
    id: requestId(),
    kind: item.kind || 'quote',
    text: item.text || '',
    comment: item.comment || '',
    title: item.title || '',
    summary: item.summary || '',
    sideChatId: item.sideChatId || '',
    nodeKey: item.nodeKey || ''
  };
  list.push(entry);
  codexCitationsBySession.set(session.id, list);
  renderComposer();
  if (sendNow) void sendTurn();
  else if (!keepFocus) $('promptInput')?.focus();
  return entry;
};
const updateCodexCitationComment = (sessionId, citeId, comment) => {
  if (!sessionId || !citeId) return;
  const list = [...(codexCitationsBySession.get(sessionId) || [])];
  const cite = list.find(c => c.id === citeId);
  if (!cite || cite.comment === comment) return;
  cite.comment = comment;
  codexCitationsBySession.set(sessionId, list);
  renderComposer();
};
const removeCodexCitation = (sessionId, citeId) => {
  if (!sessionId || !citeId) return;
  const list = (codexCitationsBySession.get(sessionId) || []).filter(c => c.id !== citeId);
  codexCitationsBySession.set(sessionId, list);
  renderComposer();
};

function renderCodexSideChatTimeline(items, status, tabId, { openWorkKeys, closedWorkKeys } = {}) {
  const rawTurns = conversationTurns(timelineTurns(items || []));
  if (!rawTurns.length) return '';
  const sessionRunning = ['running', 'starting', 'waiting_approval', 'waiting_input', 'interrupting'].includes(status);
  return rawTurns.map((turn, idx) => {
    const isLast = idx === rawTurns.length - 1;
    turn.status = isLast && sessionRunning ? (status === 'waiting_input' ? 'waiting_input' : 'inProgress') : (status === 'interrupted' && isLast ? 'interrupted' : status === 'failed' && isLast ? 'failed' : 'completed');
    const user = turn.items.find(it => it.type === 'userMessage');
    const result = turnResult(turn);
    const workItems = turn.items.filter(it => it !== user && it !== result && it.type !== 'reasoning');
    const parts = [];
    if (user) {
      parts.push(`<div class="message you t3-user-msg sc-msg"><div class="message-body"><div class="bubble markdown">${renderSentCitationsHtml(user.text || '', s => renderMarkdown(s))}</div></div></div>`);
    }
    if (workItems.length) {
      const wKey = `sc:${tabId}:w:${turn.turnId || turn.id || idx}`;
      const open = openWorkKeys?.has(wKey) ? true : closedWorkKeys?.has(wKey) ? false : turnIsProcessing(turn);
      const rows = displayTimelineRows(workItems).map(row => {
        if (row.type === 'processGroup') {
          return `<div class="sc-work-line"><span class="process-icon" aria-hidden="true">${CODEX_HAMMER_SVG}</span><span>${escapeHtml(processGroupLabel(row.items))}</span></div>`;
        }
        if (row.type === 'agentMessage') {
          return `<div class="t3-interleaved-note markdown">${renderMarkdown(row.text || '')}</div>`;
        }
        return '';
      }).filter(Boolean).join('');
      if (rows) {
        parts.push(`<details class="t3-work-toggle" data-sc-wkey="${escapeHtml(wKey)}"${open ? ' open' : ''}><summary><span class="t3-work-label">${escapeHtml(codexWorkHeaderLabel(turn))}</span><span class="t3-work-chevron" aria-hidden="true">${CHEVRON_DOWN_SVG}</span></summary><div class="t3-work-body">${rows}</div></details>`);
      }
    } else if (turnIsProcessing(turn)) {
      parts.push(`<div class="sc-work-line"><i class="activity-dot"></i><span>${escapeHtml(codexWorkHeaderLabel(turn))}</span></div>`);
    }
    if (result) {
      parts.push(`<div class="message assistant t3-asst-msg sc-msg"><div class="message-body"><div class="bubble markdown">${renderMarkdown(result.text || '正在生成输出…')}</div></div></div>`);
    }
    return `<section class="sc-turn">${parts.join('')}</section>`;
  }).join('');
}

citationNotePopover = createCitationNotePopover();

const syncSideChatContextForCurrentMode = () => {
  if (!sideChatCtrl) return;
  if (inspectorModeRef === 't3') {
    const info = t3Mode.getActiveThreadInfo();
    sideChatCtrl.syncParentContext({ mode: 't3', parentId: info.id, parentTitle: info.title, sideChats: info.sideChats });
  } else {
    const s = activeSession();
    const rel = s ? codexRelationsCache.get(s.id) : null;
    sideChatCtrl.syncParentContext({ mode: 'codex', parentId: s?.id || null, parentTitle: s?.title || '', sideChats: rel?.sideChats || [] });
  }
};

let t3ModeModulePromise = null;
let t3ModeImpl = null;
let t3RenderMd = null;
const ensureT3Mode = () => {
  if (t3ModeImpl) return Promise.resolve(t3ModeImpl);
  if (!t3ModeModulePromise) {
    t3ModeModulePromise = import('./t3-mode.js').then(mod => {
      t3RenderMd = mod.renderT3Markdown;
      t3ModeImpl = mod.setupT3Mode({
        api: hubApi,
        closeMobileNavigation,
        inspector: {
          updateBadge: updateInspectorBadge,
          openSubagentModal,
          closeInspector: () => setInspectorOpen(false)
        },
        onOpenSideChat: ({ createNew, sideChatId, threadId, threadTitle, sideChats }) => {
          sideChatCtrl?.openSideChat({ mode: 't3', parentId: threadId, parentTitle: threadTitle, sideChatId, createNew, sideChats });
        },
        onSideChatEvent: (kind, payload) => {
          if (kind === 'updated') sideChatCtrl?.onT3SideChatUpdated(payload);
          else if (kind === 'removed') sideChatCtrl?.onT3SideChatRemoved(payload);
        },
        onEditCitationNote: opts => citationNotePopover.open(opts),
        onActiveThreadChange: () => { if (inspectorModeRef === 't3') syncSideChatContextForCurrentMode(); }
      });
      return t3ModeImpl;
    }).catch(err => {
      t3ModeModulePromise = null;
      throw err;
    });
  }
  return t3ModeModulePromise;
};
const t3Mode = {
  setActive: active => {
    if (!active && !t3ModeImpl) return;
    if (active) void ensureT3Mode().then(impl => impl.setActive(true));
    else t3ModeImpl.setActive(false);
  },
  refreshInspector: () => t3ModeImpl?.refreshInspector?.(),
  refreshRelations: () => t3ModeImpl?.refreshRelations?.(),
  getActiveThreadInfo: () => t3ModeImpl?.getActiveThreadInfo?.() || {},
  hasActiveThread: () => Boolean(t3ModeImpl?.hasActiveThread?.()),
  addCitation: (...args) => t3ModeImpl?.addCitation?.(...args),
  openThreadInMain: (...args) => t3ModeImpl?.openThreadInMain?.(...args)
};

sideChatCtrl = createSideChatController({
  api: hubApi,
  renderT3Markdown: (txt, tid) => t3RenderMd ? t3RenderMd(txt, tid) : renderMarkdown(txt),
  renderCodexMarkdown: txt => renderMarkdown(txt),
  renderCodexTimeline: renderCodexSideChatTimeline,
  onBeforeOpen: () => { if (typeof window !== 'undefined' && window.innerWidth < 1280) setInspectorOpen(false); },
  getParentContext: () => {
    if (inspectorModeRef === 't3') {
      const info = t3Mode.getActiveThreadInfo();
      return { modelLabel: info.modelLabel, modelSelection: info.modelSelection, runtimeMode: info.runtimeMode };
    }
    const c = choicesFor();
    return { modelLabel: c.model || 'Codex' };
  },
  loadCodexSideChat: async sideId => {
    const s = state.sessions.find(it => it.id === sideId);
    if (!s) return null;
    if (!s.historyLoaded || s.cachedPreview) {
      await loadSessionHistory(s).catch(() => {});
    }
    const view = viewFor(s);
    return { items: view?.timeline || [], status: s.status, title: s.title };
  },
  createCodexSideChat: async (parentId, title) => {
    const res = await api(`/api/sessions/${encodeURIComponent(parentId)}/sidechat`, {
      method: 'POST',
      body: JSON.stringify(title ? { title } : {})
    });
    if (res?.session) {
      if (!state.sessions.some(s => s.id === res.session.id)) state.sessions.unshift(res.session);
      codexRelationsCache.delete(parentId);
      return res.session;
    }
    return null;
  },
  sendCodexSideChatTurn: async (sideId, text, atts = []) => {
    const target = state.sessions.find(it => it.id === sideId);
    if (!target) throw new Error('侧聊尚未就绪，请稍后重试。');
    const imageIds = [];
    for (const a of atts) {
      const upId = requestId();
      await api('/api/uploads', { method: 'POST', body: JSON.stringify({ requestId: upId, name: a.name, dataUrl: a.dataUrl }) });
      imageIds.push(upId);
    }
    // Wait briefly if newly created side chat is still awaiting threadId
    let waitMs = 0;
    while (!target.threadId && waitMs < 8000) {
      await new Promise(r => setTimeout(r, 250));
      waitMs += 250;
    }
    if (!target.threadId) throw new Error('侧聊正在连接桌面端，请稍后再试。');
    const choices = choicesFor();
    await api(`/api/sessions/${encodeURIComponent(sideId)}/turns`, {
      method: 'POST',
      body: JSON.stringify({ ...turnInput(target, text, imageIds, choices), requestId: requestId() })
    });
  },
  stopCodexSideChat: async sideId => {
    await api(`/api/sessions/${encodeURIComponent(sideId)}/interrupt`, { method: 'POST' });
  },
  deleteCodexSideChat: async sideId => {
    await api(`/api/sessions/${encodeURIComponent(sideId)}/sidechat`, { method: 'DELETE' });
    state.sessions = state.sessions.filter(it => it.id !== sideId);
    const parent = activeSession();
    if (parent) codexRelationsCache.delete(parent.id);
    render();
  },
  addSideChatToMainComposer: item => {
    if (inspectorModeRef === 't3') t3Mode.addCitation(item);
    else addCodexCitation(item);
  },
  openThreadInMain: tid => t3Mode.openThreadInMain(tid),
  openSessionInMain: sid => void openSession(sid),
  onRelationsChanged: () => {
    if (inspectorModeRef === 't3') t3Mode.refreshRelations();
    else {
      const s = activeSession();
      if (s) { codexRelationsCache.delete(s.id); void loadCodexRelations(s, { force: true }); }
    }
  },
  openCitationNote: opts => citationNotePopover.open(opts)
});

$('codexCitationTray')?.addEventListener('click', event => {
  const session = activeSession();
  if (!session) return;
  const list = [...(codexCitationsBySession.get(session.id) || [])];
  const rmBtn = event.target.closest('[data-cite-rm]');
  if (rmBtn) {
    codexCitationsBySession.set(session.id, list.filter(c => c.id !== rmBtn.dataset.citeRm));
    renderComposer();
    return;
  }
  const jumpBtn = event.target.closest('[data-cite-jump]');
  if (jumpBtn) {
    const cite = list.find(c => c.id === jumpBtn.dataset.citeJump);
    if (!cite) return;
    const jumped = cite.kind !== 'sidechat' && syncCitationHighlights($('messages'), list, { flashText: cite.text, flashNodeKey: cite.nodeKey || '' });
    if (!jumped) {
      const prevComment = cite.comment || '';
      citationNotePopover.open({
        rect: jumpBtn.getBoundingClientRect(),
        initialComment: prevComment,
        allowSend: !$('sendBtn')?.disabled,
        onDraftChange: comment => updateCodexCitationComment(session.id, cite.id, comment),
        onSave: comment => { updateCodexCitationComment(session.id, cite.id, comment); $('promptInput')?.focus(); },
        onDismiss: comment => { updateCodexCitationComment(session.id, cite.id, comment); },
        onCancel: () => { updateCodexCitationComment(session.id, cite.id, prevComment); },
        onSend: comment => { updateCodexCitationComment(session.id, cite.id, comment); void sendTurn(); }
      });
    }
    return;
  }
  const editBtn = event.target.closest('[data-cite-edit]');
  if (editBtn) {
    const cite = list.find(c => c.id === editBtn.dataset.citeEdit);
    if (!cite) return;
    const prevComment = cite.comment || '';
    citationNotePopover.open({
      rect: editBtn.getBoundingClientRect(),
      initialComment: prevComment,
      allowSend: !$('sendBtn')?.disabled,
      onDraftChange: comment => updateCodexCitationComment(session.id, cite.id, comment),
      onSave: comment => { updateCodexCitationComment(session.id, cite.id, comment); $('promptInput')?.focus(); },
      onDismiss: comment => { updateCodexCitationComment(session.id, cite.id, comment); },
      onCancel: () => { updateCodexCitationComment(session.id, cite.id, prevComment); },
      onSend: comment => { updateCodexCitationComment(session.id, cite.id, comment); void sendTurn(); }
    });
  }
});

const productMode = setupChatGptMode({
  api: hubApi,
  onModeChange: mode => {
    inspectorModeRef = mode;
    setInspectorOpen(false);
    if (mode === 't3') {
      sideChatCtrl?.close?.();
      t3Mode.setActive(true);
    } else {
      t3Mode.setActive(false);
      const s = activeSession();
      renderInspector(s, s ? viewFor(s) : {});
    }
    syncSideChatContextForCurrentMode();
  }
});
codexMinimap = createMinimapController($('messages'), $('codexMinimap'), {
  turnSelector: '.turn',
  getTurnLabel: el => el.querySelector('.user-message .bubble')?.textContent?.trim() || '对话回合'
});
if (typeof document !== 'undefined' && typeof mountVisualizeHost === 'function' && $('messages')) {
  codexVisualizeHost = mountVisualizeHost({
    container: $('messages'),
    onFollowUp: ({ prompt }) => {
      const input = $('promptInput');
      if (!input || !prompt) return;
      input.value = prompt;
      saveDraft();
      autoResizePrompt();
      syncCodexStopSendVisibility();
      input.focus();
    }
  });
}
bindInspectorDiffPopover();
setupSelectionToolbar({
  getActiveMode: () => inspectorModeRef,
  canAskInSideChat: () => inspectorModeRef === 't3' ? t3Mode.hasActiveThread() : Boolean(activeSession()),
  onQuote: (text, meta) => {
    if (inspectorModeRef === 't3') {
      const allowSend = t3Mode.hasActiveThread();
      citationNotePopover.open({
        rect: meta?.rect,
        range: meta?.range,
        initialComment: '',
        allowSend,
        onSave: comment => t3Mode.addCitation({ kind: 'quote', text, comment }),
        onSend: comment => t3Mode.addCitation({ kind: 'quote', text, comment }, { sendNow: true })
      });
      return;
    }
    const session = activeSession();
    if (!session) return;
    // Exact native T3 behavior: insert the blue citation chip into the composer IMMEDIATELY on clicking 引用.
    const created = addCodexCitation({ kind: 'quote', text, comment: '', nodeKey: meta?.nodeKey || '' }, { keepFocus: true });
    if (!created) return;
    const allowSend = Boolean(!$('sendBtn')?.disabled);
    citationNotePopover.open({
      rect: meta?.rect,
      range: meta?.range,
      initialComment: '',
      allowSend,
      onDraftChange: comment => updateCodexCitationComment(session.id, created.id, comment),
      onSave: comment => {
        updateCodexCitationComment(session.id, created.id, comment);
        $('promptInput')?.focus();
      },
      onDismiss: comment => {
        if (comment) updateCodexCitationComment(session.id, created.id, comment);
      },
      onCancel: () => {
        removeCodexCitation(session.id, created.id);
      },
      onSend: comment => {
        updateCodexCitationComment(session.id, created.id, comment);
        void sendTurn();
      }
    });
  },
  onAskInSideChat: text => {
    if (inspectorModeRef === 't3') {
      const info = t3Mode.getActiveThreadInfo();
      if (!info.id) return;
      sideChatCtrl.askInSideChat({ mode: 't3', parentId: info.id, parentTitle: info.title || '主对话', selectedText: text });
      return;
    }
    const session = activeSession();
    if (!session) return;
    sideChatCtrl.askInSideChat({ mode: 'codex', parentId: session.id, parentTitle: session.title || '主对话', selectedText: text });
  }
});
$('modeTabs')?.addEventListener('click', event => {
  const btn = event.target.closest('[data-quick-mode]');
  if (btn) productMode.setMode(btn.dataset.quickMode);
});
// Codex filter popover & pinned bottom settings popover
const closeCodexPopovers = () => {
  $('codexFilterPopover')?.classList.add('hidden');
  $('codexFilterBtn')?.setAttribute('aria-expanded', 'false');
  $('codexSettingsPopover')?.classList.add('hidden');
  $('codexSettingsBtn')?.setAttribute('aria-expanded', 'false');
};
$('codexFilterBtn')?.addEventListener('click', () => {
  const pop = $('codexFilterPopover');
  const open = pop?.classList.contains('hidden');
  closeCodexPopovers();
  if (open) {
    renderCodexProjectPopover();
    pop.classList.remove('hidden');
    $('codexFilterBtn').setAttribute('aria-expanded', 'true');
    $('codexProjectSearch')?.focus();
  }
});
$('codexProjectSearch')?.addEventListener('input', event => {
  state.codexProjectSearch = event.target.value;
  renderCodexProjectPopover();
});
function syncCodexLimitButtons() {
  document.querySelectorAll('#codexFilterPopover [data-sidebar-limit]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.sidebarLimit === String(state.codexDefaultLimit)));
  });
}
syncCodexLimitButtons();
document.querySelectorAll('#codexFilterPopover [data-sidebar-limit]').forEach(btn => {
  btn.addEventListener('click', () => {
    const raw = btn.dataset.sidebarLimit;
    const next = raw === 'all' ? 'all' : ([5, 10, 20].includes(Number(raw)) ? Number(raw) : 10);
    state.codexDefaultLimit = next;
    state.codexFeedLimit = next;
    try { safeStorageSet('codex-relay-sidebar-limit', String(next)); } catch {}
    syncCodexLimitButtons();
    renderCodexFlatFeed();
    bindSessionRows();
    window.dispatchEvent(new CustomEvent('codex-sidebar-limit-change', { detail: next }));
  });
});
window.addEventListener('codex-sidebar-limit-change', event => {
  const raw = event.detail;
  const next = raw === 'all' ? 'all' : ([5, 10, 20].includes(Number(raw)) ? Number(raw) : 10);
  state.codexDefaultLimit = next;
  state.codexFeedLimit = next;
  syncCodexLimitButtons();
  renderCodexFlatFeed();
  bindSessionRows();
});
$('codexProjectPopoverList')?.addEventListener('click', event => {
  const quickNew = event.target.closest('[data-codex-new-in-project]');
  if (quickNew) {
    event.stopPropagation();
    const projectId = quickNew.dataset.codexNewInProject;
    closeCodexPopovers();
    if (projectId) {
      try { enterDraftNewThread(projectId); }
      catch (error) { showComposeNotice(error?.message || '进入草稿对话失败', true); }
    }
    return;
  }
  const row = event.target.closest('[data-codex-filter-project]');
  if (!row) return;
  state.codexProjectFilter = row.dataset.codexFilterProject || '';
  state.codexFeedLimit = state.codexDefaultLimit;
  try {
    if (state.codexProjectFilter) safeStorageSet('codex-relay-project-filter', state.codexProjectFilter);
    else safeStorageRemove('codex-relay-project-filter');
  } catch {}
  closeCodexPopovers();
  renderSessions();
});
$('codexSettingsBtn')?.addEventListener('click', () => {
  const pop = $('codexSettingsPopover');
  const open = pop?.classList.contains('hidden');
  closeCodexPopovers();
  if (open) {
    pop.classList.remove('hidden');
    $('codexSettingsBtn').setAttribute('aria-expanded', 'true');
  }
});
$('codexSettingsPopover')?.addEventListener('click', event => {
  if (event.target.closest('#deviceSettingsBtn,#performanceSettingsBtn,#installAppBtn')) closeCodexPopovers();
});
$('manageProjectsBtn')?.addEventListener('click', closeCodexPopovers);
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('.filter-anchor') && !event.target.closest('#codexSettingsPopover') && !event.target.closest('#codexSettingsBtn')) {
    closeCodexPopovers();
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeCodexPopovers();
});
const lightboxState={items:[],index:0};
let lightboxLoadSeq=0;
const lightboxPreloaded=new Set();
function mediaPreviewVariantUrl(rawUrl,variant){
  if(!rawUrl||!rawUrl.startsWith('/api/'))return rawUrl;
  try{
    const u=new URL(rawUrl,typeof location!=='undefined'?location.origin:'http://localhost');
    u.searchParams.set('preview',variant);
    return u.pathname+u.search;
  }catch{return rawUrl;}
}
function renderImageLightbox(){
  const modal=$('imageLightboxModal');
  if(!modal||!lightboxState.items.length)return;
  const seq=++lightboxLoadSeq;
  const idx=Math.max(0,Math.min(lightboxState.items.length-1,lightboxState.index));
  lightboxState.index=idx;
  const item=lightboxState.items[idx];
  const img=$('lightboxImg'),err=$('lightboxError');
  if($('lightboxTitle'))$('lightboxTitle').textContent=item.name||'图片预览';
  if($('lightboxCounter'))$('lightboxCounter').textContent=lightboxState.items.length>1?`${idx+1} / ${lightboxState.items.length}`:'';
  if($('lightboxOpenRaw'))$('lightboxOpenRaw').href=item.url;
  if(err)err.classList.add('hidden');
  if(img){
    img.hidden=false;
    img.alt=item.name||'';
    const thumbUrl=mediaPreviewVariantUrl(item.url,'1');
    const hdUrl=mediaPreviewVariantUrl(item.url,'lg');
    if(hdUrl===item.url){
      img.classList?.remove('is-loading-hd');
      img.onerror=()=>{if(seq!==lightboxLoadSeq)return;img.hidden=true;err?.classList.remove('hidden');};
      img.onload=()=>{if(seq!==lightboxLoadSeq)return;img.hidden=false;err?.classList.add('hidden');};
      img.src=item.url;
    }else{
      img.onerror=()=>{if(seq!==lightboxLoadSeq)return;img.hidden=true;img.classList?.remove('is-loading-hd');err?.classList.remove('hidden');};
      img.onload=()=>{if(seq!==lightboxLoadSeq)return;img.hidden=false;err?.classList.add('hidden');};
      img.classList?.add('is-loading-hd');
      img.src=thumbUrl;
      if(typeof Image!=='undefined'){
        const probe=new Image();
        probe.decoding='async';
        probe.onload=()=>{
          if(seq!==lightboxLoadSeq)return;
          img.src=hdUrl;
          img.classList?.remove('is-loading-hd');
          img.hidden=false;
          err?.classList.add('hidden');
        };
        probe.onerror=()=>{
          if(seq!==lightboxLoadSeq)return;
          img.src=item.url;
          img.classList?.remove('is-loading-hd');
        };
        probe.src=hdUrl;
      }
    }
  }
  if(typeof Image!=='undefined' && lightboxState.items.length>1){
    for(const adjIdx of [idx+1,idx-1]){
      const adj=lightboxState.items[adjIdx];
      if(!adj?.url)continue;
      const adjHd=mediaPreviewVariantUrl(adj.url,'lg');
      if(adjHd===adj.url || lightboxPreloaded.has(adjHd) || lightboxPreloaded.size>=32)continue;
      lightboxPreloaded.add(adjHd);
      const pre=new Image();pre.decoding='async';pre.src=adjHd;
    }
  }
  const multi=lightboxState.items.length>1;
  if($('lightboxPrevBtn'))$('lightboxPrevBtn').hidden=!multi;
  if($('lightboxNextBtn'))$('lightboxNextBtn').hidden=!multi;
}
function openImageLightbox(items,startIndex=0){
  lightboxState.items=items.filter(x=>x&&x.url);
  lightboxState.index=startIndex;
  if(!lightboxState.items.length)return;
  renderImageLightbox();
  $('imageLightboxModal')?.classList.remove('hidden');
  $('lightboxCloseBtn')?.focus?.();
}
function closeImageLightbox(){
  const modal=$('imageLightboxModal');
  if(!modal)return;
  lightboxLoadSeq++;
  modal.classList.add('hidden');
  const img=$('lightboxImg');
  if(img){img.onerror=null;img.onload=null;img.classList?.remove('is-loading-hd');img.removeAttribute('src');}
  lightboxState.items=[];
  lightboxState.index=0;
}
$('lightboxCloseBtn')?.addEventListener('click',closeImageLightbox);
$('lightboxPrevBtn')?.addEventListener('click',()=>{
  if(lightboxState.items.length<2)return;
  lightboxState.index=(lightboxState.index-1+lightboxState.items.length)%lightboxState.items.length;
  renderImageLightbox();
});
$('lightboxNextBtn')?.addEventListener('click',()=>{
  if(lightboxState.items.length<2)return;
  lightboxState.index=(lightboxState.index+1)%lightboxState.items.length;
  renderImageLightbox();
});
$('imageLightboxModal')?.addEventListener('click',event=>{
  if(event.target===$('imageLightboxModal')||event.target===$('lightboxStage'))closeImageLightbox();
});
document.addEventListener('keydown',event=>{
  const modal=$('imageLightboxModal');
  if(!modal||modal.classList.contains('hidden'))return;
  if(event.key==='Escape'){event.preventDefault();closeImageLightbox();}
  else if(event.key==='ArrowLeft'&&lightboxState.items.length>1){
    event.preventDefault();
    lightboxState.index=(lightboxState.index-1+lightboxState.items.length)%lightboxState.items.length;
    renderImageLightbox();
  }else if(event.key==='ArrowRight'&&lightboxState.items.length>1){
    event.preventDefault();
    lightboxState.index=(lightboxState.index+1)%lightboxState.items.length;
    renderImageLightbox();
  }
});
function openPastedTextModal(id){
  const item=state.pastedTexts.find(entry=>entry.id===id);
  const modal=$('pastedTextModal');
  if(!item||!modal)return;
  activePastedTextPreviewId=id;
  if($('pastedTextModalTitle'))$('pastedTextModalTitle').textContent=item.name||'pasted-text.txt';
  if($('pastedTextModalMeta'))$('pastedTextModalMeta').textContent=formatPastedTextStats(item.text);
  if($('pastedTextModalBody'))$('pastedTextModalBody').textContent=item.text;
  modal.classList.remove('hidden');
}
function closePastedTextModal(){
  activePastedTextPreviewId=null;
  $('pastedTextModal')?.classList?.add('hidden');
}
function clearCodeBlockWrapOverrides(){
  const messages=$('messages');
  if(!messages)return;
  for(const block of messages.querySelectorAll('.chat-markdown-codeblock')){
    block.classList.remove('is-wrapped','is-unwrapped');
  }
  const wrapped=Boolean(readingPrefs.get().codeWrap);
  for(const btn of messages.querySelectorAll('[data-toggle-code-wrap]')){
    btn.classList.toggle('is-active',wrapped);
    btn.setAttribute('aria-pressed',String(wrapped));
  }
}
function syncReadingPrefsUI(){
  const prefs=readingPrefs.get();
  if($('codeWrapToggle'))$('codeWrapToggle').checked=Boolean(prefs.codeWrap);
  if($('proseSizeValue'))$('proseSizeValue').textContent=`${prefs.proseSize}px`;
  if($('codeSizeValue'))$('codeSizeValue').textContent=`${prefs.codeSize}px`;
  if($('proseSizeDecBtn'))$('proseSizeDecBtn').disabled=prefs.proseSize<=PROSE_SIZE_STEPS[0];
  if($('proseSizeIncBtn'))$('proseSizeIncBtn').disabled=prefs.proseSize>=PROSE_SIZE_STEPS[PROSE_SIZE_STEPS.length-1];
  if($('codeSizeDecBtn'))$('codeSizeDecBtn').disabled=prefs.codeSize<=CODE_SIZE_STEPS[0];
  if($('codeSizeIncBtn'))$('codeSizeIncBtn').disabled=prefs.codeSize>=CODE_SIZE_STEPS[CODE_SIZE_STEPS.length-1];
}
readingPrefs.apply();
syncReadingPrefsUI();
syncAutoLoadImageToggles();
syncPromptSuggestionsToggle();
syncNoticeSoundToggles();
$('autoLoadImagesToggle')?.addEventListener('change',event=>setAutoLoadImages(event.target.checked));
$('perfAutoLoadImages')?.addEventListener('change',event=>setAutoLoadImages(event.target.checked));
$('noticeSoundToggle')?.addEventListener('change',event=>void setNoticeSoundEnabled(event.target.checked,{preview:true}));
$('codeWrapToggle')?.addEventListener('change',event=>{readingPrefs.setCodeWrap(event.target.checked);clearCodeBlockWrapOverrides();syncReadingPrefsUI();});
$('proseSizeDecBtn')?.addEventListener('click',()=>{readingPrefs.stepProseSize(-1);syncReadingPrefsUI();});
$('proseSizeIncBtn')?.addEventListener('click',()=>{readingPrefs.stepProseSize(1);syncReadingPrefsUI();});
$('proseSizeResetBtn')?.addEventListener('click',()=>{readingPrefs.resetProseSize();syncReadingPrefsUI();});
$('codeSizeDecBtn')?.addEventListener('click',()=>{readingPrefs.stepCodeSize(-1);syncReadingPrefsUI();});
$('codeSizeIncBtn')?.addEventListener('click',()=>{readingPrefs.stepCodeSize(1);syncReadingPrefsUI();});
$('codeSizeResetBtn')?.addEventListener('click',()=>{readingPrefs.resetCodeSize();syncReadingPrefsUI();});
$('closePastedTextModalBtn')?.addEventListener('click',closePastedTextModal);
$('pastedTextModal')?.addEventListener('click',event=>{if(event.target===$('pastedTextModal'))closePastedTextModal();});
$('pastedTextRemoveBtn')?.addEventListener('click',()=>{
  if(!activePastedTextPreviewId)return;
  state.pastedTexts=state.pastedTexts.filter(item=>item.id!==activePastedTextPreviewId);
  closePastedTextModal();saveDraft();renderComposer();
});
$('pastedTextExpandBtn')?.addEventListener('click',()=>{
  const item=state.pastedTexts.find(entry=>entry.id===activePastedTextPreviewId);
  if(!item){closePastedTextModal();return;}
  const input=$('promptInput');
  if(input){
    input.value=input.value?`${input.value}\n\n${item.text}`:item.text;
    promptHistoryNav.reset();
  }
  state.pastedTexts=state.pastedTexts.filter(entry=>entry.id!==item.id);
  closePastedTextModal();saveDraft();autoResizePrompt();renderComposer();input?.focus?.();
});
$('composerReplyBanner')?.addEventListener('click', event => {
  const session = activeSession();
  if (!session) return;
  if (event.target.closest('[data-reply-dismiss]')) {
    codexReplyBySession.delete(session.id);
    renderComposer();
    return;
  }
  const jumpBtn = event.target.closest('[data-reply-jump]');
  if (jumpBtn) {
    const targetId = jumpBtn.dataset.replyJump;
    if (!targetId) return;
    const msgEl = $('messages')?.querySelector?.(`.message.assistant[data-message-id="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(targetId) : targetId.replace(/"/g, '\\"')}"]`);
    if (msgEl) {
      msgEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      msgEl.classList.remove('message-link-highlight');
      void msgEl.offsetWidth;
      msgEl.classList.add('message-link-highlight');
      setTimeout(() => msgEl.classList.remove('message-link-highlight'), 2200);
    }
  }
});
$('editFromHereCancelBtn')?.addEventListener('click', closeEditFromHereModal);
$('editFromHereKeepFilesBtn')?.addEventListener('click', confirmEditFromHere);
$('editFromHereModal')?.addEventListener('click', event => {
  if (event.target === $('editFromHereModal')) closeEditFromHereModal();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  const modal = $('editFromHereModal');
  if (modal && !modal.classList.contains('hidden')) {
    event.preventDefault();
    closeEditFromHereModal();
  }
});
$('promptSuggestionsToggle')?.addEventListener('change',event=>setPromptSuggestionsEnabled(event.target.checked));
codexThreadFind = createCodexThreadFind({
  container: $('messages'),
  bar: $('codexThreadFindBar'),
  input: $('codexThreadFindInput'),
  countEl: $('codexThreadFindCount'),
  prevBtn: $('codexThreadFindPrevBtn'),
  nextBtn: $('codexThreadFindNextBtn'),
  closeBtn: $('codexThreadFindCloseBtn'),
  isActive: () => !document.body.classList.contains('mode-t3') && Boolean(activeSession()) && ![...document.querySelectorAll('.modal')].some(m => !m.classList.contains('hidden'))
});
codexThreadMenu = createCodexThreadMenu({
  menuEl: $('codexThreadMenu'),
  renameModal: $('renameThreadModal'),
  renameInput: $('renameThreadInput'),
  renameError: $('renameThreadError'),
  renameSaveBtn: $('renameThreadSaveBtn'),
  renameCancelBtn: $('renameThreadCancelBtn'),
  deleteModal: $('deleteThreadModal'),
  deleteDescEl: $('deleteThreadDesc'),
  deleteError: $('deleteThreadError'),
  deleteConfirmBtn: $('deleteThreadConfirmBtn'),
  deleteCancelBtn: $('deleteThreadCancelBtn'),
  onAction: async (action, session, payload) => {
    try {
      if (action === 'pin') {
        await toggleCodexPin(session);
      } else if (action === 'settle') {
        await settleCodexSession(session, !session.settled);
      } else if (action === 'snooze') {
        await snoozeCodexSession(session, payload || {});
      } else if (action === 'unsnooze') {
        await snoozeCodexSession(session, { mode: null });
      } else if (action === 'unread') {
        await toggleSessionUnread(session);
      } else if (action === 'rename') {
        await renameSession(session, payload?.title || '');
      } else if (action === 'discard-draft') {
        discardSessionDraft(session.id);
      } else if (action === 'handoff-t3') {
        codexT3Handoff?.open(session);
      } else if (action === 'copy-link') {
        await copySessionLink(session);
      } else if (action === 'archive') {
        await archiveSession(session);
      } else if (action === 'delete') {
        await deleteSession(session);
      }
    } catch (error) {
      if (action === 'rename' || action === 'delete') throw error;
      showComposeNotice(error.message || '操作失败', true);
    }
  }
});
codexQuickSwitcher = createQuickSwitcher({
  modalEl: $('quickSwitcherModal'),
  inputEl: $('quickSwitcherInput'),
  listEl: $('quickSwitcherList'),
  metaEl: $('quickSwitcherMeta'),
  clearBtn: $('quickSwitcherClearBtn'),
  getSessions: () => {
    const scope = typeof activeSidebarDeviceScope === 'function' ? activeSidebarDeviceScope() : '';
    return scope ? state.sessions.filter(s => s.deviceId === scope) : state.sessions;
  },
  getActiveSessionId: () => state.activeSessionId,
  getProjectName: s => projectName(s),
  renderBadgeHtml: name => projectBadgeHtml(name),
  renderDeviceBadgeHtml: s => {
    const scope = typeof activeSidebarDeviceScope === 'function' ? activeSidebarDeviceScope() : '';
    return !scope && typeof formatRemoteDeviceBadgeHtml === 'function' ? formatRemoteDeviceBadgeHtml(s, state.devices) : '';
  },
  getQuickActions: () => [
    { id: 'new-thread', label: '新建对话（当前项目）', icon: '+', shortcut: '' },
    { id: 'new-thread-pick', label: '选择项目新建对话…', icon: '⊞', shortcut: '' },
    { id: 'next-pending', label: '打开下一个待处理对话', icon: '→', shortcut: '' },
    { id: 'find-in-thread', label: '在当前对话中查找', icon: '⌕', shortcut: 'Ctrl+F' },
    { id: 'toggle-sidebar', label: '显示 / 隐藏左侧栏', icon: '◧', shortcut: 'Ctrl+B' }
  ],
  searchBodyApi: (q, signal) => fetch(`/api/search?q=${encodeURIComponent(q)}&deviceId=${encodeURIComponent((typeof activeSidebarDeviceScope==='function'?activeSidebarDeviceScope():state.selectedDeviceId) || '')}`, { credentials: 'same-origin', signal }).then(r => r.ok ? r.json() : { bodyMatches: [] }),
  recentSearches: createRecentSearches({ storage: privacyAwareStorage }),
  onSelectSession: async (sessionId, { highlightQuery } = {}) => {
    await openSession(sessionId);
    if (highlightQuery && state.activeSessionId === sessionId) {
      codexThreadFind?.open?.(highlightQuery);
    }
  },
  onRunAction: async (actionId) => {
    if (actionId === 'new-thread') openNewThreadFlow();
    else if (actionId === 'new-thread-pick') codexNewThreadPalette?.open();
    else if (actionId === 'next-pending') await openNextPending();
    else if (actionId === 'find-in-thread') codexThreadFind?.open();
    else if (actionId === 'toggle-sidebar') {
      const hidden = Boolean($('app')?.classList?.contains('sidebar-hidden'));
      if (hidden) $('showSidebarBtn')?.click();
      else $('hideSidebarBtn')?.click();
    }
  }
});
$('openQuickSwitcherBtn')?.addEventListener('click', () => codexQuickSwitcher?.open());
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
    if (document.body.classList.contains('mode-t3')) return;
    event.preventDefault();
    codexQuickSwitcher?.toggle();
  }
});
codexNewThreadPalette = createNewThreadPalette({
  modalEl: $('newThreadPaletteModal'),
  inputEl: $('newThreadPaletteInput'),
  listEl: $('newThreadPaletteList'),
  errorEl: $('newThreadPaletteError'),
  metaEl: $('newThreadPaletteMeta'),
  advancedBtn: $('newThreadPaletteAdvancedBtn'),
  getProjects: newThreadPaletteProjects,
  getCurrentProjectId: () => state.codexProjectFilter || state.activeProjectId || sessionProjectId(activeSession()) || '',
  getSummaryText: newThreadSummaryText,
  renderBadgeHtml: name => projectBadgeHtml(name),
  onSelectProject: project => enterDraftNewThread(project.id),
  onOpenAdvanced: () => openModal()
});
codexT3Handoff = createCodexT3Handoff({
  modalEl: $('handoffToT3Modal'),
  titleInput: $('handoffT3TitleInput'),
  projectSelect: $('handoffT3ProjectSelect'),
  modelSelect: $('handoffT3ModelSelect'),
  scopeSelect: $('handoffT3ScopeSelect'),
  noteInput: $('handoffT3NoteInput'),
  autoSwitchInput: $('handoffT3AutoSwitch'),
  sendNowInput: $('handoffT3SendNow'),
  metaEl: $('handoffT3Meta'),
  errorEl: $('handoffT3Error'),
  submitBtn: $('handoffT3SubmitBtn'),
  cancelBtn: $('handoffT3CancelBtn'),
  closeBtn: $('handoffT3CloseBtn'),
  api,
  onSuccess: (result, { autoSwitch, sendImmediately } = {}) => {
    const notice = (sendImmediately || result?.sent)
      ? '已将对话交接给 T3 并开始执行'
      : '已在 T3 创建对话并填入上下文，由你决定是否发送';
    showComposeNotice(notice);
    setTimeout(() => {
      if ($('composeError')?.textContent === notice) showComposeNotice('');
    }, 3200);
    if (autoSwitch) {
      productMode.setMode('t3');
      if (result?.threadId) {
        void ensureT3Mode().then(async impl => {
          await impl.openThreadInMain?.(result.threadId, {
            draftText: result.sent ? '' : (result.prompt || ''),
            refresh: true,
            focusComposer: !result.sent
          });
        });
      }
    }
  }
});
$('handoffToT3Btn')?.addEventListener('click', () => {
  const s = activeSession();
  if (s && !s.cachedPreview) codexT3Handoff?.open(s);
});
$('sessionTitle')?.addEventListener('dblclick', () => {
  const s = activeSession();
  if (s && !s.cachedPreview) codexThreadMenu?.openRenameModal(s);
});
$('codexUndoBtn')?.addEventListener('click', () => {
  void codexUndoManager.undo();
});
document.addEventListener('keydown', event => {
  if (document.body.classList.contains('mode-t3') || $('app')?.classList.contains('t3-mode')) return;
  if ([...document.querySelectorAll('.modal')].some(m => !m.classList.contains('hidden'))) return;
  if (codexThreadMenu?.isMenuOpen?.()) return;
  const tag = event.target?.tagName;
  const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable;
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'z' && !isEditable) {
    if (codexUndoManager.current()) {
      event.preventDefault();
      void codexUndoManager.undo();
    }
    return;
  }
  if (event.altKey && !event.ctrlKey && !event.metaKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    if (!lastCodexFlatOrder.length) return;
    event.preventDefault();
    const curIdx = lastCodexFlatOrder.indexOf(state.activeSessionId);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const nextIdx = curIdx < 0 ? 0 : Math.max(0, Math.min(lastCodexFlatOrder.length - 1, curIdx + delta));
    const targetId = lastCodexFlatOrder[nextIdx];
    if (targetId && targetId !== state.activeSessionId) void openSession(targetId);
    return;
  }
  if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyE' && !isEditable) {
    const active = activeSession();
    if (active && !active.cachedPreview && !WORKING_STATUS_LIST.includes(active.status)) {
      event.preventDefault();
      void settleCodexSession(active, !active.settled);
    }
    return;
  }
  if (event.key === 'F2' && !event.altKey && !event.ctrlKey && !event.metaKey && !isEditable) {
    const active = activeSession();
    if (active && !active.cachedPreview) {
      event.preventDefault();
      startInlineRename(active);
    }
  }
});
boot();
