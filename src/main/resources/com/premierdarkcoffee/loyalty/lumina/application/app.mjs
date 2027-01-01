import { usageReport } from '../memberships/assistant-usage.mjs';
import { assistantPlan,stopAssistant } from '../memberships/assistant-plan.mjs';
import { assistantPlanPage } from '../presentation/pages/assistant-plan.mjs';
import { assistantOffer } from '../memberships/rates.mjs';
import { activityQuery } from '../assistant/activity.mjs';
import { publicChat, webChatRoutes } from './web-chat-routes.mjs';
import { saveControl } from '../assistant/spend.mjs';
import { spendReport } from '../assistant/spend-report.mjs';
import { usagePage } from '../presentation/pages/assistant-spend.mjs';
import { decodePick, acceptSelection, reviewSelection } from '../memberships/service-selection.mjs';
import { selectionReview, resumeSelection } from '../presentation/pages/selection-pages.mjs';
import { serviceQuote, acceptService, stopService, serviceHistory } from '../memberships/service-checkout.mjs';
import { syncServiceRates } from '../memberships/service-charges.mjs';
import { servicePanel, serviceReview } from '../presentation/pages/rate-pages.mjs';
import { accountOutlook, planComparison, pricedContracts, walletCutPeriod } from '../memberships/cut-outlook.mjs';
import { agencyCut, followUp, recordContact } from '../businesses/follow-up.mjs';
import { agencyTransferAlerts, alertPage, alertSummary, changeAlerts } from '../production/alert-center.mjs';
import { alertsView } from '../presentation/pages/alerts.mjs';
import { browserAlerts } from '../production/browser-alerts.mjs';
import { installPage } from '../presentation/pages/install.mjs';
import { agencyFinance, financeCsv } from '../billing/agency-finance.mjs';
import { financePage } from '../presentation/pages/agency-finance.mjs';
import { agencyCollections } from '../businesses/wallet-collections.mjs';
import { collectionListPage } from '../presentation/pages/wallet-collections.mjs';
import { chargePaymentsPage, chargePaymentsUrl, walletCutPage } from '../presentation/pages/wallet-cut-page.mjs';
import { agencyOutlookPage, followUpPage } from '../presentation/pages/agency-follow-up.mjs';
import { planComparisonPanel } from '../presentation/pages/plan-comparison.mjs';
import { requestProgressSql } from '../production/request-progress.mjs';
import { operationState, operatingSql, requestBusinessSql } from '../businesses/operation-state.mjs';
import { teamAdministrator } from '../access/team-administration.mjs';
import { teamRoutes } from './team-routes.mjs';
import { assistantAdminRoutes, assistantRoutes, assistantWebhook } from './assistant-routes.mjs';
import { caseRoute, inboxRoutes } from './inbox-routes.mjs';
import { caseFolder, casePath, inboxSummary, recentCases } from '../production/inbox.mjs';
import { inboxNotice, inboxRows } from '../presentation/pages/inbox-pages.mjs';
import { ownerAssistantStatus } from '../assistant/status.mjs';
import { attentionToday } from '../assistant/attention.mjs';
import {agendaRoutes,googleReturn} from './agenda-routes.mjs';
import {googleWorker,callback as googleCallback} from '../agenda/google.mjs';
import { assistantQueue } from '../assistant/messages.mjs';
import { assistantProviders } from '../assistant/providers.mjs';
import { transferRoutes } from './transfer-routes.mjs';
import { fileDetails, saveFile, commentPiece, trackCorrection, resolveComment } from '../content/deliverables.mjs';
import { contractSummary } from '../presentation/pages/contract-summary.mjs';
import { homeTransferNotices, notificationFilters, notificationReturn, notifications, seeNotification, reopenNotification } from '../production/notifications.mjs';
import { calendarVisit, visitCalendar } from '../production/calendar-file.mjs';
import { accessShell } from '../presentation/pages/public-shell.mjs';
import { homepage } from '../presentation/pages/homepage.mjs';
import { legalPage } from '../presentation/pages/legal-pages.mjs';
import { legalDocuments } from '../presentation/pages/legal-links.mjs';
import { canonicalTarget, legacyRedirectAllowed } from '../shared/routes.mjs';
import { serviceState, requireService, serviceCatalog, beginService, completeWalletActivation, finishWelcome, routeService } from '../businesses/services.mjs';
import { serviceStatus } from '../businesses/service-status.mjs';
import { businessStatusPage } from '../presentation/pages/service-status-pages.mjs';
import { dayActivity, dayVisits, greeting } from '../production/business-day.mjs';
import {commitServiceDecision,serviceDecision} from '../memberships/service-control.mjs';
import {servicePaused,servicePauses} from '../businesses/service-pause-state.mjs';
import {serviceControlPage,pausedServicePage} from '../presentation/pages/service-control-page.mjs';
import { servicesPage, collaboratorServicesPage, ownerServiceModel } from '../presentation/pages/service-center.mjs';
import { serviceCalendar } from '../memberships/service-agenda.mjs';
import { walletCalendar } from '../memberships/wallet-dates.mjs';
import { subscriptionStatus } from '../memberships/subscription-status.mjs';
import { journeyNotices, walletStatusView } from '../presentation/pages/subscription-status.mjs';
import { walletHomeEntry, walletPaymentReminder, walletTrialReminder } from '../presentation/pages/wallet-reminders.mjs';
import { assistantStatusNotice, welcomePage, inactiveServicePage } from '../presentation/pages/welcome-pages.mjs';
import { promoUnits, videoPromotionOpen } from '../campaigns/december-video.mjs';
import { courtesyState, markCourtesyDelivered, setCourtesyDisplay } from '../production/courtesy.mjs';
import { courtesyNotice, decemberVideosPage, courtesyOwnerPage, courtesyAdminPage } from '../presentation/pages/courtesy-pages.mjs';
import { businessWorkSummary } from '../businesses/work-summary.mjs';
import { businessDirectory } from '../businesses/directory.mjs';
import { businessDirectoryPage } from '../presentation/pages/business-directory-pages.mjs';
import { receiptPage, receiptText } from '../presentation/pages/billing-account-pages.mjs';
import { businessControl, requireOperating, requestBusinessChange, createBusinessControlSync, businessStates } from '../businesses/control.mjs';
import { controlPage, accountPage as billingAccountPage } from '../presentation/pages/business-control-pages.mjs';
import { paymentInput, chargeInput, emptyAccount } from '../billing/payment-input.mjs';
import { walletComparison } from '../presentation/pages/wallet-benefits.mjs';
import { legalProfile, saveLegalProfile } from '../billing/subscription.mjs';
import { subscriptionPage, legalProfilePage } from '../presentation/pages/subscription-pages.mjs';
import { openWalletOrders, walletPlanContext } from '../memberships/wallet-overview.mjs';
import { walletCheckoutPage } from '../presentation/pages/wallet-checkout-pages.mjs';
import { nativeConsent, confirmedBranchCount, inTrial, paidFrom, paidWallet, setChoice, standardFor, standardIds, trialChoice, trialDate, walletLine } from '../memberships/trial.mjs';
import { advanceCalendar, pauseTrial, scheduledTrialPlan, stopReviewedSchedule, syncCalendars, expiryAlerts } from '../memberships/calendar.mjs';
import { includesWallet, walletCheckout, validateWalletCheckout, confirmWalletCheckout } from '../memberships/wallet-checkout.mjs';
import { canReadFidelityReport, centralPaths, managementSections, managementTitles } from '../wallet/management-policy.mjs';
import { managementPage, managementFramePage, managementDocument } from '../presentation/pages/management-pages.mjs';
import { offerEditor } from '../presentation/pages/offer-editor.mjs';
import { agendaData } from '../production/agenda.mjs';
import { agencyProductionData } from '../production/agency-work.mjs';
import { attentionPage, workdayAgenda } from '../presentation/pages/workday-pages.mjs';
import { workspaceTasks, setTaskPin } from '../production/workspace-tasks.mjs';
import { helpPage } from '../presentation/pages/help-page.mjs';
import { quickTasks, taskDirectory, taskFilters, taskUrl } from '../presentation/pages/task-directory.mjs';
import { businessOverview, attentionData } from '../production/overview.mjs';
import { requestAccessSql } from '../access/content-policy.mjs';
import { walletSections } from '../wallet/access-policy.mjs';
import { createServer } from 'node:http';
import { loadAssets, serveAsset, versionedPage, walletAssetResponder, workspaceHints } from './public-assets.mjs';
import { activate, approveCompany, authenticate, authenticateLegacy, claimIdentity, can, changePassword, companyFor, createAgency, createSession, createTeamMember,
  getSession, limit, logout, manageAccount, register, requireAccess, requireAgency, requireOwner, teamMember, updateGrants, updateMember, updateContact } from '../access/accounts.mjs';
import { teamDirectory, teamHistory } from '../access/team-directory.mjs';
import { consultTeams } from '../access/team-consultation.mjs';
import { teamsConsultationPage } from '../presentation/pages/team-consultation-pages.mjs';
import { saveTeamAccess } from '../access/team-access.mjs';
import { equal } from '../access/security.mjs';
import { acceptQuote, cancelContract, contractsFor, createPlan, currentQuote, getPlan, hidePlan, listPlans, offerQuote } from '../memberships/billing.mjs';
import { event, channels, areas, integer, isId, now, localDay, Problem, requireThat, socialChannels, text } from '../shared/domain.mjs';
import { cashierAssets, createLoyaltyBridge } from '../wallet/bridge.mjs';
import { createWalletWorkspace } from '../wallet/wallet.mjs';
import { addEvidence, addPiece, addPublication, addVisit, createRequest, editPiece, finishVisit, getPiece, getRequest,
  requestCounts, reviewPiece, updateRequest } from '../production/production.mjs';
import { addLocation, addMapsMetric, addReview, addSocialMetric, analytics, mapsData, publicationsFor } from '../analytics/reporting.mjs';
import { accountPage, publicPage, identityMigrationPage } from '../presentation/pages/account-pages.mjs';
import { invitePage, memberPage, newMemberPage, teamPage } from '../presentation/pages/team-pages.mjs';
import { button, card, esc, form, hidden, localLink, page, pathFor } from '../presentation/pages/components.mjs';
import { cookieFrom, json, readForm, readJson, redirect, securityHeaders, send, sessionCookie } from '../presentation/pages/http.mjs';
import { homePage, requestDetail } from '../presentation/pages/production-pages.mjs';
import { mapsPage, metricsPage } from '../presentation/pages/service-pages.mjs';
import { cashierHtml, loyaltyWorkspaceHtml, walletPage, walletReportPage } from '../presentation/pages/wallet-pages.mjs';
import { agencyOverview, agencyProduction, channelWorkspace } from '../presentation/pages/workspace-pages.mjs';

import { correctionContext } from '../content/corrections.mjs';
import { contentData } from '../content/workspace.mjs';
import { contentShell } from '../presentation/pages/content-shell.mjs';
import { recordingForm } from '../presentation/pages/content-forms.mjs';
import { newRequestPage } from '../presentation/pages/request-composer.mjs';
import { contentPage } from '../presentation/pages/content-pages.mjs';
import { packagesPage, orderPage } from '../presentation/pages/package-pages.mjs';
import { withEligibility, legacySelection } from '../memberships/coverage.mjs';
import { ordersFor, getOrder, submitOrder, offerOrder, acceptOrder, activateOrder, cancelOrder, inclusiveEnd } from '../memberships/orders.mjs';

const assets = {
  // Preserve cascade order. Individual styles are still available to independent documents.
  '/assets/portal-base.css':[['lumina.css','workspace.css','modules.css','experience.css','central.css'],'text/css; charset=utf-8'],
  '/assets/portal-workspace.css':[['account.css','lumina-2.css','alerts.css','workspace-4.css'],'text/css; charset=utf-8'],
  // Older documents can still request the original full bundle.
  '/assets/portal-tools.css':[['deliveries.css','team.css','account.css','billing-workspace.css','welcome.css','lumina-2.css','alerts.css','workspace-4.css','inbox.css'],'text/css; charset=utf-8'],
  '/assets/booking-openings.js':['booking-openings.js','text/javascript; charset=utf-8'],
  '/assets/booking-sync.js':['booking-sync.js','text/javascript; charset=utf-8'],
  '/assets/booking-list.js':['booking-list.js','text/javascript; charset=utf-8'],
  '/assets/booking-find.js':['booking-find.js','text/javascript; charset=utf-8'],
  '/assets/booking-settings.js':['booking-settings.js','text/javascript; charset=utf-8'],
  '/assets/agenda.css':['agenda.css','text/css; charset=utf-8'],
  '/assets/help.css':['help.css','text/css; charset=utf-8'],
  '/assets/help-search.mjs':['help-search.mjs','text/javascript; charset=utf-8'],
  '/assets/booking-test.css':['booking-test.css','text/css; charset=utf-8'],
  '/assets/legal.css':['legal.css','text/css; charset=utf-8'],
  '/assets/appearance.css':['appearance.css','text/css; charset=utf-8'],
  '/assets/appearance-dark.css':['appearance-dark.css','text/css; charset=utf-8'],
  '/assets/liquid-glass.css':['liquid-glass.css','text/css; charset=utf-8'],
  '/assets/crystal-pearl.webp':['crystal-pearl.webp','image/webp'],
  '/assets/lumina-prism.webp':['lumina-prism.webp','image/webp'],
  '/assets/crystal-night.webp':['crystal-night.webp','image/webp'],
  '/assets/workspace-surfaces.css':['workspace-surfaces.css','text/css; charset=utf-8'],
  '/assets/appearance.js':['appearance.js','text/javascript; charset=utf-8'],
  '/assets/glass-pickers.css':['glass-pickers.css','text/css; charset=utf-8'],
  '/assets/glass-pickers.mjs':['glass-pickers.mjs','text/javascript; charset=utf-8'],
  '/assets/color-tools.css':['color-tools.css','text/css; charset=utf-8'],
  '/assets/color-tools.mjs':['color-tools.mjs','text/javascript; charset=utf-8'],
  '/assets/date-tools.css':['date-tools.css','text/css; charset=utf-8'],
  '/assets/date-tools.mjs':['date-tools.mjs','text/javascript; charset=utf-8'],
  '/assets/report-period.js':['report-period.js','text/javascript; charset=utf-8'],
  '/assets/report-period.css':['report-period.css','text/css; charset=utf-8'],
  '/assets/price-lines.mjs':['price-lines.mjs','text/javascript; charset=utf-8'],
  '/assets/assistant-prices.mjs':['assistant-prices.mjs','text/javascript; charset=utf-8'],
  '/assets/assistant-return.js':['assistant-return.js','text/javascript; charset=utf-8'],
  '/assets/assistant-preview.js':['assistant-preview.js','text/javascript; charset=utf-8'],
  '/assets/assistant-usage.css':['assistant-usage.css','text/css; charset=utf-8'],
  '/assets/assistant-spend.js':['assistant-spend.js','text/javascript; charset=utf-8'],
  '/assets/assistant-spend.css':['assistant-spend.css','text/css; charset=utf-8'],
  '/assets/assistant-usage.js':['assistant-usage.js','text/javascript; charset=utf-8'],
  '/assets/assistant-draft.js':['assistant-draft.js','text/javascript; charset=utf-8'],
  '/assets/assistant-signup.js':['assistant-signup.js','text/javascript; charset=utf-8'],
  '/assets/chat-widget.js':['chat-widget.js','text/javascript; charset=utf-8'],
  '/assets/chat-widget.css':['chat-widget.css','text/css; charset=utf-8'],
  '/assets/web-chat.js':['web-chat.js','text/javascript; charset=utf-8'],
  '/assets/web-chat.css':[['web-chat.css','assistant-terms.css'],'text/css; charset=utf-8'],
  '/assets/assistant-admin.js':['assistant-admin.js','text/javascript; charset=utf-8'],
  '/assets/assistant-admin.css':['assistant-admin.css','text/css; charset=utf-8'],
  '/assets/assistant.css':[['assistant.css','assistant-terms.css'],'text/css; charset=utf-8'],
  '/assets/portada-social.jpg':['portada-social.jpg','image/jpeg'],
  '/assets/portada.webp':['portada.webp','image/webp'],
  '/assets/portada-small.webp':['portada-small.webp','image/webp'],
  '/assets/portada.css':['portada.css','text/css; charset=utf-8'],
  '/assets/studio.webp':['studio.webp','image/webp'],
  '/assets/studio-small.webp':['studio-small.webp','image/webp'],
  '/assets/service-rates.js':['service-rates.js','text/javascript; charset=utf-8'],
  '/manifest.webmanifest':['manifest.webmanifest','application/manifest+json; charset=utf-8'],
  '/sw.js':['sw.js','text/javascript; charset=utf-8'],
  '/offline':['offline.html','text/html; charset=utf-8'],
  '/assets/offline.css':['offline.css','text/css; charset=utf-8'],
  '/assets/offline.js':['offline.js','text/javascript; charset=utf-8'],
  '/assets/install.css':['install.css','text/css; charset=utf-8'],
  '/assets/lumina-app.js':['lumina-app.js','text/javascript; charset=utf-8'],
  '/assets/service-tabs.css':['service-tabs.css','text/css; charset=utf-8'],
  '/assets/service-tabs.js':['service-tabs.js','text/javascript; charset=utf-8'],
  '/assets/alerts.css':['alerts.css','text/css; charset=utf-8'],
  '/assets/browser-alerts.js':['browser-alerts.js','text/javascript; charset=utf-8'],
  '/assets/browser-alerts.css':['browser-alerts.css','text/css; charset=utf-8'],
  '/assets/lumina-180.png':['lumina-180.png','image/png'],
  '/assets/lumina-192.png':['lumina-192.png','image/png'],
  '/assets/lumina-512.png':['lumina-512.png','image/png'],
  '/assets/finance.css':['finance.css','text/css; charset=utf-8'],
  '/assets/finance.js':['finance.js','text/javascript; charset=utf-8'],
  '/assets/payments.css':['payments.css','text/css; charset=utf-8'],
  '/assets/account-center.css':['account-center.css','text/css; charset=utf-8'],
  '/assets/business-home.css':['business-home.css','text/css; charset=utf-8'],
  '/assets/liquid-workspace.css':['liquid-workspace.css','text/css; charset=utf-8'],
  '/assets/liquid-workspace.js':['liquid-workspace.js','text/javascript; charset=utf-8'],
  '/assets/service-center.css':['service-center.css','text/css; charset=utf-8'],
  '/assets/service-rates.css':[['service-rates.css','assistant-terms.css'],'text/css; charset=utf-8'],
  '/assets/workspace-4.css':['workspace-4.css','text/css; charset=utf-8'],
  '/assets/quick-tasks.mjs':['quick-tasks.mjs','text/javascript; charset=utf-8'],
  '/assets/workspace-tasks.mjs':['workspace-tasks.mjs','text/javascript; charset=utf-8'],
  '/assets/task-search.mjs':['task-search.mjs','text/javascript; charset=utf-8'],
  '/assets/lumina-2.css':['lumina-2.css','text/css; charset=utf-8'],
  '/assets/access.css':['access.css','text/css; charset=utf-8'],
  '/assets/homepage.js':['homepage.js','text/javascript; charset=utf-8'],
  '/assets/homepage.css':['homepage.css','text/css; charset=utf-8'],
  '/assets/deliveries.css':['deliveries.css','text/css; charset=utf-8'],
  '/assets/deliveries.js':['deliveries.js','text/javascript; charset=utf-8'],
  '/assets/corrections.css':['corrections.css','text/css; charset=utf-8'],
  '/assets/corrections.js':['corrections.js','text/javascript; charset=utf-8'],
  '/assets/studio.css':['studio.css','text/css; charset=utf-8'],
  '/assets/studio.js':['studio.js','text/javascript; charset=utf-8'],
  '/assets/welcome.css':['welcome.css','text/css; charset=utf-8'],
  '/assets/identity.js':['identity.js','text/javascript; charset=utf-8'],
  '/assets/identity-rules.mjs':['identity-rules.mjs','text/javascript; charset=utf-8'],
  '/assets/billing-workspace.css':['billing-workspace.css','text/css; charset=utf-8'],
  '/assets/billing-workspace.js':['billing-workspace.js','text/javascript; charset=utf-8'],
  '/assets/wallet-status.js':['wallet-status.js','text/javascript; charset=utf-8'],
  '/assets/wallet-subscription.js':['wallet-subscription.js','text/javascript; charset=utf-8'],
  '/assets/account.css': ['account.css','text/css; charset=utf-8'],
  '/assets/team.css': ['team.css','text/css; charset=utf-8'],
  '/assets/team.js': ['team.js','text/javascript; charset=utf-8'],
  '/assets/lumina-symbol-small.webp': ['lumina-symbol-small.webp','image/webp'],
  '/assets/instagram-small.webp': ['instagram-small.webp','image/webp'],
  '/assets/tiktok-small.webp': ['tiktok-small.webp','image/webp'],
  '/assets/instagram.webp': ['instagram.webp','image/webp'],
  '/assets/tiktok.jpg': ['tiktok.jpg','image/jpeg'],
  '/assets/practical.css': ['practical.css','text/css; charset=utf-8'],
  '/assets/management-launch.js': ['management-launch.js','text/javascript; charset=utf-8'],
  '/assets/lumina-symbol.png': ['lumina-symbol.png','image/png'],
  '/assets/lumina-logo.png': ['lumina-logo.png','image/png'],
  '/assets/central.css': ['central.css','text/css; charset=utf-8'],
  '/assets/offers.js': ['offers.js','text/javascript; charset=utf-8'],
  '/assets/offers.css': ['offers.css','text/css; charset=utf-8'],
  '/assets/management-frame.js': ['management-frame.js','text/javascript; charset=utf-8'],
  '/assets/experience.css': ['experience.css','text/css; charset=utf-8'],
  '/assets/message-search.css':[['message-search.css','conversation-head.css'],'text/css; charset=utf-8'],
  '/assets/conversation-activity.js':['conversation-activity.js','text/javascript; charset=utf-8'],
  '/assets/conversation-activity.css':['conversation-activity.css','text/css; charset=utf-8'],
  '/assets/answer-tools.js':['answer-tools.js','text/javascript; charset=utf-8'],
  '/assets/message-search.js':['message-search.js','text/javascript; charset=utf-8'],
  '/assets/inbox-list.js':['inbox-list.js','text/javascript; charset=utf-8'],
  '/assets/inbox-conversation.js':['inbox-conversation.js','text/javascript; charset=utf-8'],
  '/assets/inbox.css':['inbox.css','text/css; charset=utf-8'],
  '/assets/requests.js': ['requests.js','text/javascript; charset=utf-8'],
  '/assets/content.css': ['content.css','text/css; charset=utf-8'],
  '/assets/modules.css': ['modules.css','text/css; charset=utf-8'],
  '/assets/packages.js': ['packages.js','text/javascript; charset=utf-8'],
  '/assets/lumina.css': ['lumina.css','text/css; charset=utf-8'],
  '/assets/lumina.js': ['lumina.js','text/javascript; charset=utf-8'],
  '/assets/cashier.js': ['cashier.js','text/javascript; charset=utf-8'],
  '/assets/workspace.css': ['workspace.css','text/css; charset=utf-8'],
  '/assets/loyalty-workspace.css': ['loyalty-workspace.css','text/css; charset=utf-8'],
  '/assets/wallet-opening.js': ['wallet-opening.js','text/javascript; charset=utf-8'],
  '/assets/loyalty-context.js': ['loyalty-context.js','text/javascript; charset=utf-8'],
  '/assets/loyalty-launch.js': ['loyalty-launch.js','text/javascript; charset=utf-8'],
};
const sourceAssets = loadAssets(assets);
const workspaceLinks = workspaceHints(sourceAssets);
const hintPages = new Set([
  '/home','/wallet','/wallet/management','/account','/content','/services','/attention','/plans','/plans/wallet',
  '/services/web','/services/brand','/services/maps','/wallet/benefits','/actions'
]);
const operations = {
  '/state':updateRequest, '/quote':offerQuote,
  '/accept':(db,actor,company,request,data)=>acceptQuote(db,actor,company,request,data.quote),
  '/visits':addVisit, '/visits/close':finishVisit, '/pieces':addPiece,
};
const pieceOperations = {
  edit:editPiece, review:reviewPiece, evidence:addEvidence, publication:addPublication, measure:addSocialMetric, comment:commentPiece, track:trackCorrection, resolve:resolveComment,
};
function getRequestPage(db,actor,company,url,request,feedback=null,query=null) {
  const context=query&&correctionContext(query,actor);
  const focusedComment=query?.get('comment')||null;
  const pieces = db.all('SELECT * FROM pieces WHERE company_id=? AND request_id=? ORDER BY created_at,id',company.id,request.id)
    .map(piece=>({...fileDetails(db,company.id,piece.id,focusedComment),
      ...piece,
      promotion:db.get("SELECT produced_on,unit_minor FROM december_video_deliveries WHERE piece_id=?",piece.id),
      evidence:db.all('SELECT * FROM evidence WHERE company_id=? AND piece_id=? ORDER BY created_at,id',company.id,piece.id),
      publications:publicationsFor(db,actor,company.id,piece.id),
    }));
  const visits = db.all('SELECT * FROM visits WHERE company_id=? AND request_id=? ORDER BY starts_at,id',company.id,request.id);
  const audit = db.all("SELECT * FROM audit WHERE company_id=? AND subject='REQUEST' AND subject_id=? ORDER BY seq DESC LIMIT 100",company.id,request.id);
  const quote = actor.kind === 'COLLABORATOR' ? null : currentQuote(db,company.id,request.id);
  const plan = request.plan_id ? getPlan(db,request.plan_id) : null;
  const contracts = actor.kind === 'AGENCY' ? contractsFor(db,company.id) : [];
  let back='',detailUrl=url;
  if(context&&request.channel==='SOCIAL'&&can(actor,'SOCIAL')&&pieces.some(p=>p.comments.some(c=>c.id===focusedComment&&c.correction))){
    const {comment,via,scope,...options}=context;
    const href=pathFor(actor,scope==='global'?null:company)('/content',{view:'corrections',...options,item:comment});
    back=localLink(href+'#rc-focus','‹ Volver a correcciones','btn secondary rs-queue-link');
    if(feedback) {
      const retry='/requests/'+request.id+feedback.action;
      detailUrl=(path,params)=>url(path,path===retry?context:params);
    }
  }
  return {title:request.title,description:'',
    layout:request.channel==='SOCIAL'&&(actor.kind!=='OWNER'||can(actor,'SOCIAL'))?'content':undefined,contentView:'requests',
    omitCourtesy:request.type==='COURTESY'||request.directRate,
    body:back+(request.directRate&&actor.kind==='OWNER'?localLink('/plans?view=agreements#rate-'+request.id,'Ver condiciones y pagos','btn secondary'):'')+
      (caseFolder(db,actor,company.id,'work',request.id)==='removed'?'':localLink(url(casePath('work',request.id)),'Conversación de la solicitud','btn secondary'))+requestDetail({actor,company,url:detailUrl,request,quote,pieces,visits,audit,contracts,plan,feedback})};
}

export function createPortal({ db, key, loyaltyUrl, publicOrigin = null, integration = {}, readiness = null, fileStore = null, assistant = assistantProviders(), googleTransport=fetch }) {
  const google=googleWorker(db,key,googleTransport);
  const inbox = assistantQueue(db,key,assistant,google.wake);
  let uploadsInProgress=0;
  const wallets = createWalletWorkspace({db,key,origin:loyaltyUrl,integration});
  const sendWalletAsset=walletAssetResponder(cashierAssets);
  const notices = browserAlerts(db,key,wallets.browserPush);
  const bridge = createLoyaltyBridge({db,key,origin:loyaltyUrl,administration:wallets.teamAdministration});
  const commercialWork=new Map();
  const commercialTurn=async(companyId,work)=>{const previous=commercialWork.get(companyId)||Promise.resolve();const next=previous.catch(()=>{}).then(work);commercialWork.set(companyId,next);try{return await next;}finally{if(commercialWork.get(companyId)===next)commercialWork.delete(companyId);}};
  const controls=createBusinessControlSync({db,remote:wallets.controlRemote,ensureCompany:wallets.ensureCompany});
  const server=createServer({requestTimeout:300_000,headersTimeout:10_000},async (req,res) => {
    let actor = null;
    let company = null;
    let path = '/';
    let cash = null;
    let api = false;
    let agencyWork=false;
    let ownerWallet=null, walletRead=null, secondaryWallet=null;
    const render = (view,status=200) => {
      if(actor?.kind==='OWNER' && (path==='/home' || path==='/content' || path==='/services/web' || path==='/billing')){
        const alerts=expiryAlerts(db,actor.company_id);
        if(alerts.length)view={...view,body:alerts.map(a=>`<aside class="notice" role="status"><strong>${esc(a.name)}</strong> · Vigente hasta el ${esc(inclusiveEnd(a.ends_before))}. Por favor, realiza el pago para renovar. ${localLink('/plans?view=agreements','Ver mi suscripción')}</aside>`).join('')+view.body};
      }
      const businessState=company?.id?operationState(db,company.id):actor?.businessState;
      const blocked=Boolean(businessState&&businessState!=='ACTIVE');
      const viewer=actor?{...actor,agencyWork,businessState,businessBlocked:blocked,
        readOnlyCompany:actor.kind==='AGENCY'&&Boolean(company)&&(!agencyWork||blocked)}:null;
      let promotion='';
      if(status===200 && videoPromotionOpen() && viewer?.kind==='OWNER' && viewer.document && !blocked && !view.omitCourtesy && !path.startsWith('/plans/wallet') && view.layout!=='access') {
        const state=courtesyState(db,viewer.company_id,viewer.id);
        promotion=courtesyNotice(viewer,state,req.url);
      }
      const displayedWallet=ownerWallet||secondaryWallet;
      const showPlan=displayedWallet && !view.embeddedStatus && (!view.walletAttentionOnly||walletStatusView(displayedWallet)?.attention) && viewer?.kind==='OWNER' && ![401,403,404].includes(status) && view.layout!=='access' && path!=='/plans/wallet' && path!=='/actions';
      if(showPlan||promotion)view={...view,body:journeyNotices({
        body:view.body,status:showPlan?displayedWallet:null,promotion,below:view.walletStatusBelow,
        overview:['/home','/services','/plans'].includes(path)
      })};
      if (view.assistantStatus?.title && !blocked) view={...view,body:assistantStatusNotice(view.assistantStatus)+view.body};
      if(view.requestSummary?.due && !blocked)view={...view,body:inboxNotice(view.requestSummary)+view.body};
      const shell=view.layout==='content'?contentShell:view.layout==='access'?accessShell:page;
      return send(res,status,versionedPage(shell({actor:viewer,company,path,cash,...view}),sourceAssets));
    };
    try {
      const origin = publicOrigin || `http://127.0.0.1:${req.socket.localPort}`;
      const trusted = new URL(origin);
      requireThat(req.headers.host === trusted.host && req.url?.startsWith('/') && !req.url.startsWith('//'),
        'Origen del portal inválido.',400);
      const originalTarget = new URL(req.url,origin);
      const target = canonicalTarget(originalTarget);
      requireThat(target.origin === origin,'Ruta del portal inválida.');
      path = target.pathname;
      const method = req.method;
      const agendaList=path==='/bookings'&&method==='GET'&&req.headers['x-lumina-agenda']==='1';
      const agendaFind=path==='/bookings/find'&&method==='POST'&&req.headers.accept==='application/json';
      const agendaRead=agendaFind||agendaList||path==='/bookings/sync-status'||path==='/bookings/openings';
      const activityPath=path==='/assistant/web'||/^\/assistant\/threads(?:\/\d+)?$/.test(path);
      const watching=activityPath&&req.headers['x-lumina-activity']!==undefined;
      const inboxRead=method==='GET' && (path==='/requests'||path==='/agency/requests') && req.headers['x-lumina-inbox']==='1';
      api = inboxRead || watching || agendaRead || path==='/notifications/device' || path==='/notifications/summary' || path==='/plans/wallet/status' || path.startsWith('/api/') || path.startsWith('/wallet-api/') || path.startsWith('/management-api/');
      securityHeaders(res,['/cashier','/platform','/wallet','/wallet/management','/management/view'].includes(path),path.startsWith('/management'));
      const activity=watching?activityQuery(req):null;
      const documentPath = path.endsWith('/') ? path.slice(0, -1) : path;
      if (legalDocuments.has(documentPath)) {
        if (method !== 'GET' && method !== 'HEAD') {
          res.setHeader('Allow', 'GET, HEAD');
          return send(res, 405, 'Método no permitido.', 'text/plain; charset=utf-8');
        }
        return send(res, 200, legalPage(documentPath, legalProfile(db)));
      }
      requireThat(['GET','POST'].includes(method) || (path.startsWith('/wallet-api/')||path.startsWith('/management-api/')) && ['PUT','DELETE'].includes(method),'Método no permitido.',405);
      if(path===googleCallback&&method==='GET')return googleReturn(db,key,originalTarget.searchParams,res);
      if (path === '/integrations/whatsapp/webhook') {
        api = true;
        return await assistantWebhook({db,platform:assistant,queue:inbox,req,res,target});
      }
      if (method!=='GET') requireThat(req.headers.origin === origin,'Esta acción requiere el formulario del portal.',403);
      if(path.startsWith('/chat/')){
        api=true;
        return await publicChat({db,key,platform:assistant,req,res,target,sourceAssets});
      }
      if (/^\/(?:agency\/)?(?:plans|paquetes)\/(?:black-friday|viernes-negro)\/?$/.test(path) || path.startsWith('/assets/') && !Object.hasOwn(sourceAssets,path)) {
        throw new Problem('Página no encontrada.',404);
      }
      if(method==='GET'&&target.href!==originalTarget.href&&legacyRedirectAllowed(path))return redirect(res,target.pathname+target.search);
      if (method==='GET' && Object.hasOwn(sourceAssets,path)) {
        return serveAsset(req,res,sourceAssets[path],target.search);
      }
      if(method==='GET'&&path==='/health/ready'){
        try {return json(res,200,readiness?await readiness():(db.get('SELECT 1'),{status:'UP',service:'lumina-agency'}));}
        catch {return json(res,503,{status:'UNAVAILABLE',service:'lumina-agency'});}
      }
      if (method==='GET' && path==='/health') return json(res,200,{status:'UP',service:'lumina-agency'});
      const cookie = cookieFrom(req);
      actor = getSession(db,cookie);
      const startSession = (id,destination='/home') => {
        if (actor) { wallets.forget(actor); logout(db,actor); }
        res.setHeader('Set-Cookie',sessionCookie(createSession(db,id),trusted.protocol==='https:'));
        return redirect(res,destination);
      };
      if (method==='GET' && path==='/install') return send(res,200,installPage(Boolean(actor)));
      if (method==='GET' && path==='/') return send(res,200,homepage({signedIn:Boolean(actor),role:actor?.kind,origin:trusted.origin}));
      if (path==='/coming-soon') throw new Problem('Página no encontrada.',404);
      const publicPaths = ['/login','/register','/activate','/setup','/legacy-login'];
      if (method==='GET' && publicPaths.includes(path)) {
        if (actor) return redirect(res,!actor.document&&['/login','/legacy-login'].includes(path)?'/account/identity':'/home');
        const setupAvailable = !db.get("SELECT id FROM accounts WHERE kind='AGENCY'");
        if (path==='/setup') requireThat(setupAvailable,'La cuenta de agencia ya está configurada.',404);
        return render(publicPage(path,setupAvailable,{values:{service:target.searchParams.get('service'),pick:target.searchParams.get('pick')}}));
      }
      if (method==='POST' && ['/login','/register','/activate','/setup','/legacy-login'].includes(path)) {
        requireThat(!actor,'Cierra la sesión actual para usar otra cuenta.',409);
        limit(db,path+':'+req.socket.remoteAddress,path==='/login' ? 50 : 16);
        const data = await readForm(req);
        try {
          if (path==='/login') {
            const id=await authenticate(db,data),account=db.get('SELECT kind,document,welcome_done FROM accounts WHERE id=?',id);
            const choice=data.service==='WALLET'?'WALLET':assistantOffer(data.service)?.code;
            if(account.document&&choice){
              if(account.kind==='OWNER'&&!account.welcome_done)return startSession(id,'/welcome?service='+choice);
              if(account.kind==='OWNER'||account.kind==='AGENCY'){
                return startSession(id,choice==='WALLET'?'/wallet':account.kind==='AGENCY'?'/admin/assistant':'/assistant?offer='+choice);
              }
            }
            const pick=account.kind==='OWNER'&&decodePick(data.pick)?.pick;
            return startSession(id,!account.document?'/account/identity':account.kind==='AGENCY'?'/dashboard':
              pick?(account.welcome_done?'/plans?kind=mix&pick='+pick+'#prices':'/welcome?pick='+pick):account.welcome_done?'/home':'/welcome');
          }
          if(path==='/legacy-login')return startSession(await authenticateLegacy(db,data),'/account/identity');
          if (path==='/register') {
            const account=await register(db,key,data);
            const offer=assistantOffer(data.service);
            if(offer)return startSession(account,'/welcome?service='+offer.code);
            const pick=decodePick(data.pick)?.pick;
            return startSession(account,data.service==='WALLET'?'/welcome?service=WALLET':pick?'/welcome?pick='+pick:'/welcome');
          }
          if (path==='/activate') return startSession(await activate(db,data),'/welcome');
          return startSession(await createAgency(db,data));
        } catch(issue) {
          if (!(issue instanceof Problem) || !([400,401,409].includes(issue.status) || path==='/activate'&&issue.status===403)) throw issue;
          const setupAvailable=!db.get("SELECT id FROM accounts WHERE kind='AGENCY'");
          return render(publicPage(path,setupAvailable,{values:data,error:issue.message}),issue.status);
        }
      }
      if (!actor) {
        if (method==='GET' && !api) return redirect(res,'/login');
        throw new Problem('Inicia sesión para continuar.',401);
      }
      // Only private owner screens need account information. Assets, public pages,
      // form submissions and employee sessions never trigger a subscription read.
      // The service calculator uses local rates only. Custom Wallet offers keep
      // their live eligibility checks on the full catalogue and at checkout.
      const directPrices=method==='GET'&&actor.kind==='OWNER'&&path==='/plans'&&
        (target.searchParams.get('view')||'catalog')==='catalog'&&
        (['mix','once'].includes(target.searchParams.get('kind'))||Boolean(decodePick(target.searchParams.get('pick'))));
      const ownerScreen=/^\/(?:home|actions|content|services|wallet|plans|management|maps|calendar|attention|requests|account|team|cashier|help|metrics|reports|december-videos)(?:\/|$)/.test(path)
        && !/^\/(?:wallet\/(?:art|brand)|management\/view)(?:\/|$)/.test(path) && !/^\/requests\/[^/]+\/files\//.test(path) && (!path.endsWith('.ics')||path==='/plans/wallet/calendar.ics') && path!=='/plans/wallet/terms';
      const readOwnerWallet=async()=>{
        const own=companyFor(db,actor);
        walletRead={account:null,unavailable:false};
        if(own.loyalty_tenant && operationState(db,own.id)==='ACTIVE'){
          if(hintPages.has(path)&&!(path==='/actions'&&quickRequest)&&method==='GET'&&req.headers['sec-fetch-dest']==='document'&&
            req.headers['sec-fetch-mode']==='navigate'&&!res.headersSent&&!res.destroyed){
            res.writeEarlyHints?.(workspaceLinks);
          }
          try {walletRead.account=await wallets.statusAccount(actor,{transferUpdates:path==='/home'||path==='/attention'||path==='/account'});}
          catch(error){if(!(error instanceof Problem))throw error;walletRead.unavailable=true;}
          const fresh=getSession(db,cookie);
          requireThat(fresh?.kind==='OWNER'&&fresh.company_id===own.id&&fresh.revision===actor.revision,'Tu sesión cambió. Ingresa nuevamente.',403);
        }
        ownerWallet=subscriptionStatus(db,own.id,walletRead);
      };
      const quickRequest=target.searchParams.get('view')==='quick'&&req.headers.accept==='application/json';
      // The command palette validates its session and scope before deciding
      // whether it even needs a live Wallet check.
      if(method==='GET' && actor.kind==='OWNER' && ownerScreen && !path.startsWith('/services/manage/') && !(path==='/actions'&&quickRequest)){
        // These pages use Wallet only for the optional notice below the main task.
        // Never feed a deferred display value to access, billing, consent or cashier decisions.
        // Keep the full overview, active offers, and checkout synchronous. The
        // service inboxes and historical views display a separate owner notice.
        const view=target.searchParams.get('view');
        const secondary=directPrices||
          (path==='/plans'&&['agreements','orders'].includes(view))||
          (path==='/content'&&view&&view!=='overview')||
          /^\/(?:requests|calendar|team|help|management|reports|maps|content\/recording|plans\/(?:assistant|combine|service))(?:\/|$)/.test(path);
        if(secondary&&companyFor(db,actor).loyalty_tenant&&operationState(db,actor.company_id)==='ACTIVE'){
          secondaryWallet={companyId:actor.company_id,key:'DEFERRED'};
        }else await readOwnerWallet();
      }
      const serviceAllowed=()=>method==='GET'&&path==='/actions'||path==='/logout'||path.startsWith('/account')||path==='/help'||path==='/billing/transfers'||(method==='GET'&&(path==='/billing'||path==='/billing/transfers/new'||path.startsWith('/billing/payments/')||/^\/billing\/charges\/[\da-f-]{36}\/payments$/i.test(path)))||path==='/plans/wallet/cancel'||method==='GET'&&(path.startsWith('/plans/wallet')||path==='/home'||path==='/services'||path==='/wallet/benefits');
      const scopedCompany=actor.kind==='AGENCY'?(target.searchParams.get('company')||req.headers['x-lumina-company']):actor.company_id;
      if(scopedCompany) {
        const state=businessControl(db,scopedCompany);
        if(actor.kind!=='AGENCY'&&(state.state!=='ACTIVE'||state.pending_id||state.archived_at)) {
          const permitted=serviceAllowed();
          if(method==='GET'&&!api&&(!permitted||path==='/home'||path==='/services')) {
            company=companyFor(db,actor);
            return render({title:'Estado de tus servicios',body:businessStatusPage(actor,serviceStatus(db,actor,company.id))},permitted?200:423);
          }
          if(!permitted)requireOperating(db,scopedCompany);
        }
        if(actor.kind==='AGENCY'&&method!=='GET')requireOperating(db,scopedCompany);
      }
      if(path.startsWith('/agency/')) {
        requireAgency(actor);
        requireThat(/^\/agency\/(home|content|requests|calendar|plans|maps|businesses\/verify)(\/|$)/.test(path),'Área de trabajo no encontrada.',404);
        agencyWork=true;path=path.slice('/agency'.length);
      }
      const businessState=scopedCompany?operationState(db,scopedCompany):null;
      actor={...actor,agencyWork,businessState,businessBlocked:Boolean(businessState&&businessState!=='ACTIVE'),
        readOnlyCompany:actor.kind==='AGENCY'&&Boolean(target.searchParams.get('company'))&&(!agencyWork||businessState!=='ACTIVE')};
      if(actor.kind!=='AGENCY') {
        const scope=routeService(path);
        if(scope&&path!=='/wallet/benefits'&&serviceState(db,actor.company_id,scope)!=='ACTIVE') {
          if(method==='GET'&&!api&&servicePaused(db,actor.company_id,scope)){
            requireThat(can({...actor,services:undefined},scope),'Tu acceso no incluye este servicio.',403);
            company=companyFor(db,actor);
            return render(pausedServicePage(actor,scope),423);
          }
          if(path==='/wallet'&&method==='GET'&&actor.kind==='OWNER')return redirect(res,'/plans/wallet');
          if(method==='GET'&&!api){company=companyFor(db,actor);return render({title:serviceCatalog[scope].name,body:inactiveServicePage(actor,scope)},409);}
          requireService(db,actor.company_id,scope);
        }
      }

      const cashGrant=viewer=>db.get("SELECT branch_name,purchases,rewards FROM cash_grants WHERE account_id=? AND company_id=? AND status='ACTIVE'",viewer.id,viewer.company_id);
      if(actor.kind==='COLLABORATOR')cash=cashGrant(actor);
      if (path.startsWith('/wallet-api/')||path.startsWith('/management-api/')) {
        const management=path.startsWith('/management-api/');
        const body=method==='GET'?undefined:await readJson(req);
        actor=getSession(db,cookie);
        requireThat(actor,'Tu sesión terminó. Ingresa nuevamente.',401);
        requireThat(equal(actor.csrf,req.headers['x-lumina-csrf']),'Tu sesión de Wallet cambió. Abre de nuevo Wallet.',403);
        if(req.headers['x-lumina-company'])actor={...actor,wallet_company:req.headers['x-lumina-company']};
        const nativePath=path.slice((management?'/management-api':'/wallet-api').length);
        const forward=()=>wallets.proxy(actor,nativePath,{method,body,query:target.search,key:req.headers['idempotency-key'],surface:management?'management':'wallet'});
        const branchCreation=management && method==='POST' && nativePath==='/api/staff/branch-directory' && actor.kind==='OWNER';
        const result=branchCreation ? await commercialTurn(actor.company_id,forward) : await forward();
        return send(res,result.status,result.bytes,result.type);
      }
      if (method==='GET' && (path.startsWith('/wallet/art/') || path.startsWith('/wallet/brand/') || /^\/api\/public\/[a-z0-9-]+\/qr$/.test(path))) {
        if(target.searchParams.has('company')){actor={...actor,wallet_company:target.searchParams.get('company')};target.searchParams.delete('company');}
        const result=await wallets.artwork(actor,path,target.search);return send(res,200,result.bytes,result.type);
      }
      if (method==='GET' && path.startsWith('/loyalty-assets/')) {
        const name=path.slice('/loyalty-assets/'.length);
        return sendWalletAsset(req,res,name,await wallets.asset(actor,name));
      }
      if(method==='GET' && path==='/platform')return redirect(res,'/wallet');
      if (method==='GET' && (path==='/wallet/management' || path==='/wallet' && actor.kind!=='AGENCY' && (walletSections(actor).length || cash))) {
        if(actor.kind==='COLLABORATOR'&&cash&&path==='/wallet'&&!target.searchParams.has('section'))return redirect(res,'/cashier');
        requireThat(actor.kind!=='AGENCY','La agencia solo puede consultar Wallet desde la ficha del negocio.',403);
        company=companyFor(db,actor,target.searchParams.get('company'));
        actor={...actor,wallet_company:company.id};
        const sections=walletSections(actor);
        requireThat(actor.kind!=='COLLABORATOR'||sections.length,'Tu cuenta no tiene áreas operativas de Wallet.',403);
        const section=target.searchParams.get('section')||(actor.kind==='COLLABORATOR'?sections[0]:path==='/wallet'?'overview':'design');
        if(Object.hasOwn(centralPaths,section)){requireThat(actor.kind==='OWNER'||section==='reports'&&canReadFidelityReport(actor),'No tienes acceso a esta área.',403);return redirect(res,centralPaths[section]);}
        requireThat(sections.includes(section),'No tienes acceso a esta área de Wallet.',403);
        if(ownerWallet && ['SUSPENDED_DEBT','RESTRICTED'].includes(ownerWallet.key)){
          return render({title:'Acceso a Wallet',body:localLink('/home','Volver a mi negocio','btn secondary')},423);
        }
        try { await wallets.validate(actor); }
        catch(issue) {
          if(!(issue instanceof Problem))throw issue;
          if(issue.status===423)return render({title:'Wallet suspendida',body:card('Wallet suspendida',actor.kind==='OWNER'?'<p>Consulta el estado de tu suscripción y los cargos de Wallet que requieren atención.</p>'+localLink('/plans/wallet','Revisar mi suscripción','btn'):'<p>Comunícate con el dueño del negocio para revisar la suscripción.</p>')},423);
          const blocked=actor.kind==='OWNER'?db.all("SELECT w.account_id,a.name,a.revision FROM wallet_access w JOIN accounts a ON a.id=w.account_id WHERE w.company_id=? AND w.status='BLOCKED' AND a.active=1 AND a.kind IN ('OWNER','COLLABORATOR')",company.id):[];
          return render({title:'Abrir Wallet',body:walletPage({actor,company,error:issue.status>=500?'Wallet no está disponible en este momento. Tu cuenta y tus tarjetas se conservan. Vuelve a intentarlo en unos minutos.':issue.message,blocked})},issue.status);
        }
        company=companyFor(db,actor,company.id);
        return send(res,200,versionedPage(loyaltyWorkspaceHtml(actor,section,sections,company,cash,ownerWallet),sourceAssets));
      }
      if (method==='GET' && /^\/join\/[a-z0-9-]+$/.test(path)) {
        if(target.searchParams.has('company')){actor={...actor,wallet_company:target.searchParams.get('company')};target.searchParams.delete('company');}
        const dashboard=await wallets.validate(actor);
        requireThat((actor.kind==='OWNER'||actor.kind==='COLLABORATOR'&&(can(actor,'WALLET_CUSTOMERS','EDIT')||!target.search&&can(actor,'WALLET_DESIGN'))) && path==='/join/'+dashboard.business?.slug,'Negocio no encontrado.',404);
        return redirect(res,loyaltyUrl+path+target.search);
      }
      if (path==='/notifications/device' || path==='/notifications/open') {
        requireThat(!target.searchParams.has('company')&&!req.headers['x-lumina-company'],'Consulta tus propios avisos.',403);
        if(path==='/notifications/open'){
          requireThat(method==='GET','Acción no disponible.',405);
          return redirect(res,notices.destination(actor,target.searchParams.get('ref')));
        }
        const input=method==='POST'?await readJson(req):undefined;
        actor=getSession(db,cookie);
        requireThat(actor&&equal(actor.csrf,req.headers['x-lumina-csrf']),'La sesión cambió. Vuelve a ingresar.',403);
        if(actor.company_id)requireOperating(db,actor.company_id);
        return json(res,200,await (method==='GET'?notices.status(actor):notices.change(actor,input)));
      }
      if (api && !inboxRead && !watching && !agendaRead && path!=='/plans/wallet/status' && path!=='/notifications/summary') {
        const input = method==='POST' ? await readJson(req) : undefined;
        actor=getSession(db,cookie);
        requireThat(actor,'Tu sesión terminó. Ingresa nuevamente.',401);
        if(method!=='GET')requireThat(equal(actor.csrf,req.headers['x-lumina-csrf']),'Tu sesión cambió. Abre de nuevo Caja.',403);
        const idempotency = req.headers['idempotency-key'];
        requireThat(idempotency === undefined || /^[A-Za-z0-9_:-]{8,128}$/.test(idempotency),'Referencia de operación inválida.');
        return json(res,200,await bridge.proxy(actor,path,{method,body:input,query:target.searchParams,idempotency}));
      }
      if (method==='GET' && path==='/cashier') {
        const grant=bridge.activeGrant(actor);
        await bridge.proxy(actor,'/api/staff/dashboard',{method:'GET'});
        return send(res,200,versionedPage(cashierHtml(actor,companyFor(db,actor),grant,ownerWallet),sourceAssets));
      }
      if (method==='GET' && path.startsWith('/cashier-assets/')) {
        const name = path.slice('/cashier-assets/'.length);
        return sendWalletAsset(req,res,name,await bridge.asset(actor,name));
      }
      const uploadMatch=path.match(/^\/requests\/([^/]+)\/pieces\/([^/]+)\/upload$/);
      if(method==='POST'&&uploadMatch) {
        requireThat(actor.kind==='AGENCY'&&agencyWork&&!actor.readOnlyCompany,'Solo Lúmina adjunta entregables desde Producción.',403);
        requireThat(fileStore,'Las cargas de archivos aún no están configuradas.',503);
        company=companyFor(db,actor,target.searchParams.get('company'));
        requireOperating(db,company.id);
        requireThat(isId(uploadMatch[1])&&isId(uploadMatch[2]),'Entregable no encontrado.',404);
        getPiece(db,company.id,getRequest(db,actor,company.id,uploadMatch[1]).id,uploadMatch[2]);
        limit(db,'upload:'+actor.id,30);
        requireThat(uploadsInProgress<2,'Hay otras cargas en curso. Reintenta en un momento.',503);
        uploadsInProgress++;
        try {
        const upload=await fileStore.receive(req);
        let keep=false;
        try {
          requireThat(equal(actor.csrf,upload.fields._csrf),'El formulario venció. Abre la entrega y reintenta.',403);
          await upload.commit();
          actor=getSession(db,cookie);
          requireThat(actor,'Tu sesión terminó. Ingresa nuevamente.',401);
          actor={...actor,agencyWork,readOnlyCompany:false};
          requireThat(equal(actor.csrf,upload.fields._csrf),'Tu sesión cambió. Reintenta desde la entrega.',403);
          company=companyFor(db,actor,target.searchParams.get('company'));
          const saved=saveFile(db,actor,company,uploadMatch[1],uploadMatch[2],upload);
          keep=!saved.duplicate;
          const context=correctionContext(target.searchParams,actor);
          if(context)return redirect(res,pathFor(actor,company)('/requests/'+uploadMatch[1],context)+'#comment-'+context.comment);
          return redirect(res,pathFor(actor,company)('/requests/'+uploadMatch[1])+'#piece-'+uploadMatch[2]);
        }finally{if(!keep)await upload.remove();}
        }catch(issue){
          if(!(issue instanceof Problem)||![400,409,413,415].includes(issue.status))throw issue;
          actor=getSession(db,cookie);requireThat(actor&&actor.kind==='AGENCY','Tu sesión terminó. Ingresa nuevamente.',401);
          actor={...actor,agencyWork,readOnlyCompany:false};company=companyFor(db,actor,target.searchParams.get('company'));
          requireOperating(db,company.id);
          const latest=getRequest(db,actor,company.id,uploadMatch[1]);
          return render(getRequestPage(db,actor,company,pathFor(actor,company),latest,{action:'/pieces/'+uploadMatch[2]+'/upload',values:{},error:issue.message+' Selecciona el archivo de nuevo para reintentar.'},target.searchParams),issue.status);
        }finally{uploadsInProgress--;}
      }
      let data;
      if (method==='POST') {
        data = await readForm(req,path.startsWith('/assistant/')?131072:32768);
        actor = getSession(db,cookie);
        requireThat(actor,'Tu sesión terminó. Vuelve a iniciar sesión.',401);
        const businessState=scopedCompany?operationState(db,scopedCompany):null;
        actor={...actor,agencyWork,businessState,businessBlocked:Boolean(businessState&&businessState!=='ACTIVE'),
          readOnlyCompany:actor.kind==='AGENCY'&&Boolean(target.searchParams.get('company'))&&(!agencyWork||businessState!=='ACTIVE')};
        requireThat(equal(actor.csrf,data._csrf),'El formulario venció. Abre la página y reintenta.',403);
        if(!serviceAllowed())requireOperating(db,actor.kind==='AGENCY'?target.searchParams.get('company'):actor.company_id);
      }
      if(method==='POST'&&actor.kind==='AGENCY'&&target.searchParams.get('company')&&!agencyWork&&!['/logout','/account/password'].includes(path)) {
        throw new Problem('La ficha del negocio es de solo lectura para la agencia.',403);
      }
      if(['/notifications','/notifications/summary','/notifications/read'].includes(path)){
        const changing=path==='/notifications/read',aggregate=path==='/notifications/summary';
        requireThat(method===(changing?'POST':'GET'),'Acción no disponible.',405);
        requireThat(!target.searchParams.has('company')&&!req.headers['x-lumina-company'],'Consulta tus propios avisos.',403);
        if(aggregate)requireThat(equal(actor.csrf,req.headers['x-lumina-csrf']),'La sesión cambió.',403);
        const includeWallet=aggregate&&target.searchParams.has('wallet');
        if(includeWallet){
          requireOwner(actor);
          requireThat(target.searchParams.get('wallet')==='1'&&target.searchParams.getAll('wallet').length===1,'Consulta de Wallet inválida.');
        }
        if(actor.kind!=='AGENCY')requireOperating(db,actor.company_id);
        let account=null,partial=false;
        if(actor.kind==='AGENCY')({account,partial}=await agencyTransferAlerts(db,actor,wallets));
        if(actor.kind==='OWNER'&&companyFor(db,actor).loyalty_tenant){
          try{account=await wallets.statusAccount(actor,{transferUpdates:true,noticeSnapshot:true});}
          catch(error){if(!(error instanceof Problem)||[401,403].includes(error.status))throw error;partial=true;}
        }
        const fresh=getSession(db,cookie);
        requireThat(fresh&&fresh.kind===actor.kind&&fresh.id===actor.id&&fresh.revision===actor.revision&&
          fresh.company_id===actor.company_id&&fresh.csrf===actor.csrf,'La sesión cambió. Vuelve a ingresar.',403);
        actor=fresh;
        if(actor.kind!=='AGENCY'){
          company=companyFor(db,actor);
          requireOperating(db,company.id);
          if(account)requireThat(company.loyalty_tenant===account.business?.id,'La cuenta del negocio cambió.',409);
        }
        if(aggregate)return json(res,200,db.readSnapshot(()=>{
          const result=alertSummary(db,actor,account,partial);
          // Only the secondary display on the owner's page. This read-only account
          // snapshot never authorizes a sale or determines the terms at checkout.
          if(includeWallet)result.wallet=walletStatusView(subscriptionStatus(db,actor.company_id,{account,unavailable:partial}));
          return result;
        }));
        if(changing){
          requireThat(!partial||data.change!=='page'&&!/^(payments|transfers|receipt|collection):/.test(data.key||''),
            'Los avisos de pago aún no se han podido verificar.',503);
          return redirect(res,changeAlerts(db,actor,account,data));
        }
        const info=db.readSnapshot(()=>alertPage(db,actor,account,target.searchParams));
        return render({title:'Centro de avisos',omitCourtesy:true,body:alertsView(actor,info,partial)});
      }
      const tasksFor=(viewer,grant=cash)=>workspaceTasks(db,viewer,{cash:grant,wallet:ownerWallet});
      if(path==='/actions'||path==='/actions/pins') {
        const mutation=path==='/actions/pins';
        const quick=quickRequest;
        if(quick) {
          api=true;
          requireThat(equal(actor.csrf,req.headers['x-lumina-csrf']),'Tu sesión cambió. Vuelve a abrir las tareas.',403);
        }
        requireThat(method===(mutation?'POST':'GET'),'Acción no disponible.',405);
        requireThat(!target.searchParams.has('company')&&!req.headers['x-lumina-company'],'Abre tus tareas desde tu propio inicio.',403);
        if(actor.kind!=='AGENCY')company=companyFor(db,actor);
        if(mutation) {
          if(actor.kind==='OWNER')await readOwnerWallet();
          const filter=taskFilters(new URLSearchParams(data));
          const updated=db.transaction(()=>{
            const fresh=getSession(db,cookie);
            requireThat(fresh && fresh.id===actor.id && fresh.company_id===actor.company_id && equal(fresh.csrf,data._csrf),'Tu sesión cambió. Vuelve a abrir las tareas.',403);
            if(fresh.company_id)requireOperating(db,fresh.company_id);
            const grant=fresh.kind==='COLLABORATOR'?cashGrant(fresh):null;
            setTaskPin(db,fresh,tasksFor(fresh,grant),data.key,data.intent);
            if(quick)return quickTasks(fresh,tasksFor(fresh,grant));
          });
          if(quick)return json(res,200,updated);
          const dest=new URL(taskUrl(filter),origin);
          dest.searchParams.set('pin',data.intent==='pin'?'added':'removed');
          dest.searchParams.set('task',data.key);
          return redirect(res,dest.pathname+dest.search);
        }
        if(quick){
          if(actor.kind==='OWNER'){
            // A slow account response must not block work in other services.
            // Null Wallet state excludes all operational Wallet actions.
            if(req.headers['x-lumina-tasks']==='core')
              return json(res,200,{...quickTasks(actor,tasksFor(actor)),partial:true,canPin:false});
            if(!actor.businessBlocked&&actor.services?.includes('WALLET')){
              await readOwnerWallet();
              const fresh=getSession(db,cookie);
              requireThat(fresh?.kind==='OWNER'&&fresh.id===actor.id&&fresh.company_id===actor.company_id&&
                fresh.revision===actor.revision&&equal(fresh.csrf,req.headers['x-lumina-csrf']),'Tu sesión cambió. Vuelve a abrir las tareas.',403);
              const state=operationState(db,fresh.company_id);
              actor={...actor,...fresh,businessState:state,businessBlocked:state!=='ACTIVE'};
            }
          }
          return json(res,200,quickTasks(actor,tasksFor(actor)));
        }
        return render({title:'Buscar tareas',omitCourtesy:true,body:taskDirectory(actor,tasksFor(actor),target.searchParams,ownerWallet)});
      }
      if (path==='/logout' && method==='POST') {
        wallets.forget(actor);
        logout(db,actor);
        res.setHeader('Set-Cookie',sessionCookie('',trusted.protocol==='https:'));
        return redirect(res,'/');
      }
      const accountView=options=>{
        const sessions=db.get('SELECT count(*) FILTER (WHERE digest<>?) AS others, max(CASE WHEN digest=? THEN expires_at END) AS expiry FROM sessions WHERE account_id=? AND expires_at>?',actor.session_id,actor.session_id,actor.id,now());
        const blocked=actor.kind!=='AGENCY'&&operationState(db,actor.company_id)!=='ACTIVE';
        return {title:'Mi cuenta',omitCourtesy:true,walletAttentionOnly:true,body:accountPage(actor,{
          walletRead,blocked,otherSessions:sessions.others,expiry:sessions.expiry,...options})};
      };
      if(path==='/account/contact' && method==='POST') {
        try { updateContact(db,actor,data);return redirect(res,'/account?contact=saved'); }
        catch(issue){if(!(issue instanceof Problem))throw issue;return render(accountView({contactValues:data,contactError:issue.message}),issue.status);}
      }
      if(path==='/account/identity') {
        if(actor.document)return redirect(res,'/account');
        if(method==='POST') {
          try { limit(db,'claim-identity:'+actor.id,6);return startSession(await claimIdentity(db,actor,data),'/account'); }
          catch(issue){if(!(issue instanceof Problem))throw issue;return render({title:'Actualiza tu acceso',body:identityMigrationPage(actor,data,issue.message)},issue.status);}
        }
        return render({title:'Actualiza tu acceso',body:identityMigrationPage(actor)});
      }
      if(path==='/december-videos' && method==='GET'){
        requireOwner(actor);company=companyFor(db,actor);
        requireThat(videoPromotionOpen(),'La promoción de diciembre terminó.',410);
        return render(decemberVideosPage(actor,company));
      }
      if(path==='/courtesy'&&method==='GET') {
        requireOwner(actor);company=companyFor(db,actor);
        const state=courtesyState(db,company.id);
        if(state.status==='requested')return redirect(res,'/requests/'+state.request.id);
        if(state.status==='delivered')return render(courtesyOwnerPage(actor,company,state));
        return redirect(res,videoPromotionOpen()?'/december-videos':'/home');
      }
      if(path==='/courtesy/display'&&method==='POST') {
        requireOwner(actor);
        const compact=setCourtesyDisplay(db,actor,data.compact);
        if(req.headers.accept==='application/json')return json(res,200,{compact});
        const raw=data.return_to||'';
        const destination=/^\/[a-z]/i.test(raw)&&!/[\\\x00-\x1f]/.test(raw)?new URL(raw,origin):null;
        return redirect(res,destination?.origin===origin&&/^\/[a-z]/i.test(destination.pathname)?destination.pathname+destination.search:'/home');
      }
      const control=/^\/services\/manage\/(wallet|ai|social|maps|web|brand)$/.exec(path);
      if(control){
        requireOwner(actor);
        requireThat(!target.searchParams.has('company')&&!req.headers['x-lumina-company'],'Gestiona tus propios servicios.',403);
        company=companyFor(db,actor);
        const code=control[1].toUpperCase();
        const display=(props,status=200)=>render(serviceControlPage(actor,serviceDecision(db,actor,code),props),status);
        res.setHeader('Cache-Control','private, no-store');
        if(method==='GET')return display({saved:target.searchParams.get('saved')});
        requireThat(method==='POST','Acción no disponible.',405);
        const refresh=()=>{
          const fresh=getSession(db,cookie);
          requireThat(fresh?.kind==='OWNER'&&fresh.id===actor.id&&fresh.company_id===company.id&&fresh.revision===actor.revision&&
            equal(fresh.csrf,data._csrf),'Tu sesión cambió. Ingresa nuevamente.',403);
          requireOperating(db,company.id);
          actor=fresh;
        };
        try{
          const receipt=await commercialTurn(company.id,async()=>{
            refresh();
            const id=commitServiceDecision(db,actor,code,data);
            if(code==='WALLET'){
              await syncCalendars(db,wallets.controlRemote,company.id);
              refresh();
            }
            return id;
          });
          return redirect(res,path+'?saved='+receipt);
        }catch(issue){
          if(!(issue instanceof Problem)||![400,409].includes(issue.status))throw issue;
          refresh();
          return display({error:issue.message},issue.status);
        }
      }
      if(path==='/services/calendar.ics'&&method==='GET') {
        requireOwner(actor);
        const own=companyFor(db,actor);
        const plan=assistantPlan(db,own.id);
        const file=serviceCalendar(own,serviceHistory(db,own),plan.day,new Date(),plan);
        res.setHeader('Cache-Control','private, no-store');
        res.setHeader('Content-Disposition','attachment; filename="lumina-servicios.ics"');
        return send(res,200,file,'text/calendar; charset=utf-8');
      }
      if(path==='/services'||path==='/services/activate'||path==='/welcome') {
        requireThat(actor.kind!=='AGENCY','Esta bienvenida pertenece al negocio y su equipo.',403);
        company=companyFor(db,actor);
        const destination=({service,offer})=>service==='WALLET'?'/plans/wallet':
          service==='AI'&&assistantOffer(offer)?'/assistant?offer='+offer:serviceCatalog[service].path;
        if(path==='/welcome') {
          if(method==='GET')return render({title:'Bienvenido a Lúmina',body:resumeSelection(actor,target.searchParams.get('pick'))+welcomePage(actor,{cash,trial:actor.kind==='OWNER'?trialChoice(db,company.id):null,wantsWallet:target.searchParams.get('service')==='WALLET',offer:assistantOffer(target.searchParams.get('service'))})});
          if(actor.kind==='COLLABORATOR'){requireThat(!data.service,'Solo el dueño activa servicios.',403);finishWelcome(db,actor);return redirect(res,'/home');}
          if(data.service==='LATER'){
            const pick=decodePick(data.pick)?.pick;
            finishWelcome(db,actor);
            return redirect(res,pick?'/plans?kind=mix&pick='+pick+'#prices':'/home');
          }
          beginService(db,actor,data.service);finishWelcome(db,actor);
          return redirect(res,destination(data));
        }
        if(path==='/services'&&method==='GET') {
          const progress=ownerAssistantStatus(db,actor,assistant);
          const body=actor.kind==='OWNER'?servicesPage(db,actor,ownerWallet,progress):collaboratorServicesPage(serviceStatus(db,actor,company.id),actor,cash);
          return render({title:'Mis servicios',assistantStatus:progress,omitCourtesy:true,body});
        }
        requireOwner(actor);
        requireThat(path==='/services/activate'&&method==='POST','Acción no encontrada.',404);
        beginService(db,actor,data.service);
        return redirect(res,destination(data));
      }
      const caseMatch=caseRoute.exec(path);
      if((path==='/requests'&&method==='GET')||caseMatch) {
        if(actor.kind!=='AGENCY'||scopedCompany)company=companyFor(db,actor,scopedCompany);
        if(actor.kind==='AGENCY'&&company&&!agencyWork)actor={...actor,readOnlyCompany:true};
        // Filter the same authenticated inbox. The partial response goes through
        // the same lifecycle, company, grant, folder and read-snapshot checks.
        if(inboxRead){
          requireThat(req.headers.accept==='application/json'&&equal(actor.csrf,req.headers['x-lumina-csrf']),
            'La sesión cambió. Abre de nuevo Solicitudes.',403);
          const selected=target.searchParams.getAll('company');
          requireThat(!req.headers['x-lumina-company']&&(!selected.length||selected.length===1&&selected[0]===company?.id),
            'Abre de nuevo la bandeja del negocio.',404);
        }
        return inboxRoutes({db,actor,company,query:target.searchParams,method,data,match:caseMatch,
          render:inboxRead?view=>json(res,200,{html:view.body}):render,redirect:where=>redirect(res,where)});
      }
      if(actor.kind!=='AGENCY'&&/^\/assistant(?:\/|$)/.test(path)&&servicePaused(db,actor.company_id,'AI')){
        requireThat(actor.kind==='OWNER'||can({...actor,services:undefined},'AI'),'No tienes acceso a Lúmina IA.',403);
        if(method==='GET'&&!activity&&!req.headers['x-lumina-web-version']&&req.headers.accept!=='application/json'){
          company=companyFor(db,actor);
          return render(pausedServicePage(actor,'AI'),423);
        }
        throw new Problem('Lúmina IA está en pausa. Revisa Mis servicios.',423);
      }
      if(path==='/assistant/usage'||path==='/admin/assistant/usage'){
        const query=target.searchParams;
        requireThat(!query.has('company')&&!req.headers['x-lumina-company']&&!activity,'Abre el consumo desde tu cuenta.',403);
        if(path==='/admin/assistant/usage'){
          requireAgency(actor);
          requireThat(method==='GET','Administración solo puede consultar el consumo.',403);
        }else{
          requireOwner(actor);
          requireThat(!query.has('business')&&!data?.company_id&&!data?.business,'Abre el consumo desde tu cuenta.',403);
          company=companyFor(db,actor);
          requireOperating(db,company.id);
          if(method==='POST')return redirect(res,saveControl(db,actor,data));
        }
        requireThat(method==='GET','Acción no disponible.',405);
        return render(usagePage(actor,spendReport(db,actor,query)));
      }
      if(['/assistant/web','/admin/assistant/web'].includes(path)){
        requireThat(!target.searchParams.has('company')&&!req.headers['x-lumina-company'],'Abre el chat desde tu espacio.',403);
        if(actor.kind!=='AGENCY')company=companyFor(db,actor);
        const receiptVersion=req.headers['x-lumina-web-version'];
        if(receiptVersion!==undefined){
          api=true;
          requireThat(method==='GET'&&!activity&&path==='/assistant/web'&&actor.kind==='OWNER'&&
            req.headers.accept==='application/json'&&equal(actor.csrf,req.headers['x-lumina-csrf']),'Abre de nuevo el chat web.',403);
        }
        return webChatRoutes({db,key,actor,path,method,activity,res,query:target.searchParams,data,receiptVersion,
          origin,platform:assistant,render,redirect:where=>redirect(res,where)});
      }
      const adminAssistant=/^\/admin\/businesses\/([0-9a-f-]{36})\/assistant$/i.exec(path);
      if (path==='/admin/assistant' || adminAssistant) {
        requireAgency(actor);
        requireThat(!target.searchParams.has('company')&&!req.headers['x-lumina-company'],'Abre Lúmina IA desde la agencia.',403);
        if (adminAssistant) company=companyFor(db,actor,adminAssistant[1]);
        return assistantAdminRoutes({db,platform:assistant,actor,company:adminAssistant?company:null,method,
          query:target.searchParams,data,render,redirect:where=>redirect(res,where)});
      }
      if(path==='/bookings'||path.startsWith('/bookings/')||path==='/admin/agenda-google'){
        requireThat(!target.searchParams.has('company')&&!req.headers['x-lumina-company'],'Abre tu propia Agenda.',403);
        if(actor.kind!=='AGENCY')company=companyFor(db,actor);
        if(agendaList){
          const q=target.searchParams;
          requireThat(req.headers.accept==='application/json'&&equal(actor.csrf,req.headers['x-lumina-csrf']),
            'La sesión cambió. Abre tu Agenda de nuevo.',403);
          const tab=q.get('tab')||'day';
          const keys=['tab','date','resource','span','page',...(tab==='availability'?['time','units','nights']:['only'])];
          requireThat(['day','next','pending','availability'].includes(tab)&&[...q.keys()].every(k=>
            keys.includes(k)&&q.getAll(k).length===1),
            'Abre la vista desde la Agenda.',400);
        }
        return await agendaRoutes({db,key,res,actor,getActor:()=>getSession(db,cookie),method,path,query:target.searchParams,data,
          render:agendaFind?view=>json(res,200,{results:view.results}):
            agendaList?view=>json(res,200,view.agendaList?{html:view.body}:{reload:true}):render,
          redirect:where=>redirect(res,where),origin,google,queue:inbox,platform:assistant,transport:googleTransport});
      }
      if(path==='/assistant'||path.startsWith('/assistant/')) {
        requireThat(actor.kind!=='AGENCY'&&!req.headers['x-lumina-company'],'Abre la atención desde tu negocio.',403);
        company=companyFor(db,actor);
        const compactPreview=path==='/assistant/preview'&&method==='POST'&&req.headers.accept==='application/json';
        api=watching||compactPreview;
        return await assistantRoutes({db,key,compactPreview,activity,platform:assistant,queue:inbox,getActor:()=>getSession(db,cookie),actor,method,path,query:target.searchParams,data,res,render,redirect:where=>redirect(res,where)});
      }
      if(path==='/wallet/benefits'&&method==='GET')return render({title:'Wallet',body:walletComparison(actor)});
      if(path==='/help'&&method==='GET'&&target.searchParams.get('topic')==='payment'){
        requireOwner(actor);
        const provider=legalProfile(db);
        const contact=provider ? `<div class="actions"><a class="btn" href="mailto:${esc(provider.email)}?subject=Consulta%20de%20pago">Escribir a Lúmina</a><a class="btn secondary" href="tel:${esc(provider.phone.replace(/[^+0-9]/g,''))}">Llamar a Lúmina</a></div>`
          : '<p>Comunícate con la persona de Lúmina que atiende tu negocio.</p>';
        return render({title:'Consultar mi pago',body:card('¿Ya realizaste el pago?','<p>Abre el cargo que pagaste y elige «Ya transferí». Usa la referencia del comprobante de tu banco.</p><div class="actions">'+localLink('/billing?view=charges','Elegir mi cargo','btn')+localLink('/billing/transfers','Ver mis transferencias')+'</div>')+card('Hablar con Lúmina',contact)});
      }
      if(path==='/help'&&method==='GET') {
        return render(helpPage(actor,tasksFor(actor),legalProfile(db)));
      }
      const billingView=()=>{
        const offset=Number(target.searchParams.get('offset')||0);
        const view=target.searchParams.get('view')||(offset?'charges':'overview');
        requireThat(Number.isSafeInteger(offset)&&offset>=0&&offset<=1_000_000&&(['overview','charges','payments'].includes(view)||view==='wallet'&&actor.kind==='AGENCY'||view==='cuts'&&path==='/billing'&&actor.kind==='OWNER'),'Página inválida.');
        return {offset:view==='overview'?0:offset,view};
      };
      const transfers=path.match(/^\/(billing|admin\/businesses\/([0-9a-f-]{36}))\/transfers(?:\/(new|[0-9a-f-]{36}\/(?:confirm|decline)))?$/i);
      if(transfers){
        const agency=Boolean(transfers[2]);
        if(agency)requireAgency(actor);else requireOwner(actor);
        company=companyFor(db,actor,transfers[2]);
        const scopes=[...target.searchParams.getAll('company'),req.headers['x-lumina-company']].filter(Boolean);
        return await transferRoutes({db,wallets,actor,company,agency,tail:transfers[3]||'',method,data,query:target.searchParams,scopes,render,redirect:location=>redirect(res,location)});
      }
      const chargeHistory=path.match(/^\/(billing|admin\/businesses\/([0-9a-f-]{36}))\/charges\/([0-9a-f-]{36})\/payments$/i);
      if(chargeHistory){
        requireThat(method==='GET','Consulta no disponible.',405);
        if(chargeHistory[2])requireAgency(actor);else requireOwner(actor);
        company=companyFor(db,actor,chargeHistory[2]);
        const scope=[...target.searchParams.getAll('company'),req.headers['x-lumina-company']].filter(Boolean);
        requireThat(scope.every(id=>id===company.id),'Este cargo pertenece a otra cuenta.',403);
        requireThat(company.loyalty_tenant,'Cargo de Wallet no encontrado.',404);
        const before=target.searchParams.get('before');
        const history=await wallets.chargePayments(actor,company,chargeHistory[3],before);
        const fresh=getSession(db,cookie);
        requireThat(fresh?.id===actor.id && fresh.revision===actor.revision,'Tu sesión cambió. Ingresa nuevamente.',403);
        return render({title:'Abonos del cargo',omitCourtesy:true,body:chargePaymentsPage(history,'/'+chargeHistory[1],company,before)});
      }
      const paymentReceipt=path.match(/^\/(billing|admin\/businesses\/([0-9a-f-]{36}))\/payments\/([0-9a-f-]{36})(\.txt)?$/i);
      if(paymentReceipt) {
        requireThat(method==='GET','Consulta no disponible.',405);
        const administration=Boolean(paymentReceipt[2]);
        if(administration)requireAgency(actor);else requireOwner(actor);
        company=companyFor(db,actor,paymentReceipt[2]);
        const receipt=administration?await wallets.administration(actor,company.id,'receipt',{id:paymentReceipt[3]}):await wallets.receipt(actor,paymentReceipt[3]);
        requireThat(receipt.payment?.id===paymentReceipt[3]&&receipt.business?.id===company.loyalty_tenant,'No se pudo verificar el comprobante.',502);
        const provider=legalProfile(db),base='/'+paymentReceipt[1];
        if(paymentReceipt[4]){res.setHeader('Content-Disposition','attachment; filename="comprobante-'+receipt.payment.id+'.txt"');return send(res,200,receiptText(receipt,provider),'text/plain; charset=utf-8');}
        const charge=target.searchParams.get('charge');
        const linked=isId(charge) && (receipt.invoice?.walletDue && receipt.invoice.id===charge || receipt.allocations?.some(a=>a.invoiceId===charge));
        return render({title:'Comprobante de pago',omitCourtesy:true,body:receiptPage(actor,receipt,base,provider,linked?chargePaymentsUrl(base,charge):null)});
      }
      if(path==='/billing'&&method==='GET') {
        requireOwner(actor);company=companyFor(db,actor);
        const {offset,view}=billingView();
        if(view==='cuts'){
          const scope=[...target.searchParams.getAll('company'),req.headers['x-lumina-company']].filter(Boolean);
          requireThat(scope.every(id=>id===company.id),'Este corte pertenece a otra cuenta.',403);
          const today=localDay(),period=walletCutPeriod(target.searchParams.get('month'),today);
          const outlook=await accountOutlook(db,wallets,actor,company,today,period.cut);
          const fresh=getSession(db,cookie);
          requireThat(fresh?.id===actor.id && fresh.kind==='OWNER' && fresh.company_id===company.id && fresh.revision===actor.revision,'Tu sesión cambió. Ingresa nuevamente.',403);
          return render({title:'Cortes de Wallet',omitCourtesy:true,body:walletCutPage(period,outlook)},!outlook.available && !Array.isArray(outlook.bills)?503:200);
        }
        let account;
        try{
          if(!company.loyalty_tenant)account=emptyAccount(company,localDay());
          else if(operationState(db,company.id)!=='ACTIVE')
            account=await wallets.billingStatement(actor,company,offset);
          else account=await wallets.account(actor,offset,{transferUpdates:true});
        }
        catch(error){if(!(error instanceof Problem))throw error;ownerWallet=subscriptionStatus(db,company.id,{unavailable:true});return render({title:'Cargos y pagos',body:card('Saldo no disponible','<p>No pudimos consultar los cargos y pagos. Tus registros se conservan.</p>'+localLink('/billing','Reintentar','btn secondary'))+contractSummary(contractsFor(db,company.id),localDay())},503);}
        const contracts=view==='overview'?await pricedContracts(db,wallets,actor,company,contractsFor(db,company.id),account):[];
        ownerWallet=subscriptionStatus(db,company.id,{account});
        const schedule=view==='overview'?servicePanel(actor,pathFor(actor,company),serviceHistory(db,company),{compact:true,assistant:assistantPlan(db,company.id)}):'';
        const embeddedStatus=view==='overview'&&ownerWallet?.key.startsWith('TRIAL_')&&!walletStatusView(ownerWallet).attention;
        return render({title:'Cargos y pagos',omitCourtesy:true,embeddedStatus,body:billingAccountPage(actor,account,'/billing','',{},{
          embeddedStatus,
          view,contracts,schedule,trial:ownerWallet.trial,walletStatus:ownerWallet})});
      }
      const adminCourtesy=path.match(/^\/admin\/businesses\/([0-9a-f-]{36})\/courtesy$/i);
      if(adminCourtesy) {
        requireAgency(actor);company=companyFor(db,actor,adminCourtesy[1]);
        const show=(status=200,error='')=>render(courtesyAdminPage(actor,company,courtesyState(db,company.id),
          operationState(db,company.id)==='ACTIVE',data,error),status);
        if(method==='GET')return show();
        try {markCourtesyDelivered(db,actor,company,data);return redirect(res,path);}
        catch(issue){if(!(issue instanceof Problem)||![400,409].includes(issue.status))throw issue;return show(issue.status,issue.message);}
      }
      const administrationTeam=path.match(/^\/admin\/businesses\/([0-9a-f-]{36})\/team(?:\/|$)/i);
      if(administrationTeam) {
        requireAgency(actor);company=companyFor(db,actor,administrationTeam[1]);
        const freshActor=()=>teamAdministrator(db,getSession(db,cookie),company.id);
        return await teamRoutes({db,bridge,wallets,actor:freshActor(),company,path,method,data,query:target.searchParams,
          render,redirect:location=>redirect(res,location),freshActor});
      }
      const administration=path.match(/^\/admin\/businesses\/([0-9a-f-]{36})(?:\/(state|delete|restore|retry|payment|reverse|charge|void))?$/i);
      if(administration) {
        requireAgency(actor);company=companyFor(db,actor,administration[1]);
        const base='/admin/businesses/'+company.id;let issueText='';
        const panel=billingView();
        const view=async(status=200)=>{
          company=companyFor(db,actor,company.id);
          let account=company.loyalty_tenant?null:emptyAccount(company,localDay());if(company.loyalty_tenant)try{account=await wallets.administration(actor,company.id,'account',{offset:panel.offset});}catch(error){issueText=issueText||error.message;}
          const walletOnly=panel.view==='wallet';
          const commands=walletOnly?[]:db.all('SELECT * FROM business_commands WHERE company_id=? ORDER BY created_at DESC LIMIT 50',company.id);
          const showSummary=panel.view==='overview';
          const statusView=walletOnly || showSummary ? subscriptionStatus(db,company.id,{account,unavailable:!account&&Boolean(company.loyalty_tenant)}) : null;
          const scheduledDay=statusView?.key.startsWith('TRIAL_') && statusView.scheduledOn===statusView.trial?.endsBefore ? statusView.scheduledOn : null;
          const rows=showSummary || scheduledDay ? contractsFor(db,company.id,walletOnly?{walletSince:localDay()}:{}) : [];
          const details=walletOnly?{walletStatus:statusView}:{courtesy:courtesyState(db,company.id),work:businessWorkSummary(db,actor,company.id),serviceStatus:serviceStatus(db,actor,company.id,{nativeAccess:account?.access??null}),contracts:await pricedContracts(db,wallets,actor,company,rows,account)};
          if(scheduledDay)details.scheduledPlan=scheduledTrialPlan(rows,scheduledDay);
          return render({title:walletOnly?'Cobros de Wallet · '+company.name:'Administrar negocio',body:controlPage(actor,company,businessControl(db,company.id),commands,account,issueText,data||{},{...details,view:panel.view,action:method==='POST'?administration[2]:'',notice:{charge:'Cargo registrado.',reverse:'Registro de pago revertido.',void:'Cargo anulado.',state:'Estado actualizado.',delete:'Negocio eliminado. Su historial se conserva.',restore:'Negocio restaurado.',retry:'Sincronización confirmada.'}[target.searchParams.get('saved')]||''})},status);
        };
        if(method==='POST')try {
          let savedPayment=null;
          if(['payment','reverse','charge','void'].includes(administration[2])&&isId(data.requestKey)&&!db.get("SELECT seq FROM audit WHERE subject='BILLING_ATTEMPT' AND subject_id=? AND company_id=?",data.requestKey,company.id))event(db,actor,company.id,'BILLING_ATTEMPT',data.requestKey,'CUENTA_SOLICITADA',JSON.stringify({action:administration[2],invoice:data.invoiceId||null,payment:data.paymentId||null,reference:data.reference||null,reason:data.reason||null}),'WALLET');
          if(['state','delete','restore'].includes(administration[2])){
            requestBusinessChange(db,actor,company.id,{...data,operation:administration[2]==='delete'?'DELETE':administration[2]==='restore'?'RESTORE':'STATE',state:administration[2]==='delete'?'CLOSED':administration[2]==='restore'?'ACTIVE':data.state});await controls.sync(company.id);
          }
          else if(administration[2]==='retry'){requireThat(data.confirm==='yes','Confirma que deseas aplicar el cambio pendiente.');await controls.reconcile(company.id);}
          else if(administration[2]==='payment'){const payment=paymentInput(data);savedPayment=await wallets.administration(actor,company.id,'payments',{method:'POST',body:payment,key:data.requestKey});requireThat(isId(savedPayment.id),'No se pudo confirmar el comprobante. Reintenta el mismo pago.',502);}
          else if(administration[2]==='reverse'){requireThat(data.confirm==='yes'&&isId(data.paymentId)&&isId(data.requestKey),'Confirma la corrección.');await wallets.administration(actor,company.id,'reverse',{id:data.paymentId,method:'POST',body:{reason:text(data.reason,'motivo',5,500)},key:data.requestKey});}
          else if(administration[2]==='charge'){await wallets.administration(actor,company.id,'charges',{method:'POST',body:chargeInput(data),key:data.requestKey});}
          else if(administration[2]==='void'){requireThat(data.confirm==='yes'&&isId(data.invoiceId)&&isId(data.requestKey),'Confirma la anulación.');await wallets.administration(actor,company.id,'void',{id:data.invoiceId,method:'POST',body:{reason:text(data.reason,'motivo',5,500)},key:data.requestKey});}
          else throw new Problem('Acción no encontrada.',404);
          if(['payment','reverse','charge','void'].includes(administration[2])&&!db.get("SELECT seq FROM audit WHERE subject='BILLING' AND subject_id=? AND company_id=?",data.requestKey,company.id))event(db,actor,company.id,'BILLING',data.requestKey,'CUENTA_'+({payment:'PAGO',reverse:'REVERTIR',charge:'CARGO',void:'ANULAR'}[administration[2]]),JSON.stringify({invoice:data.invoiceId||null,payment:data.paymentId||null,reference:data.reference||null,reason:data.reason||null}),'WALLET');
          return redirect(res,savedPayment?base+'/payments/'+savedPayment.id:base+'?'+new URLSearchParams({view:administration[2]==='reverse'?'payments':['charge','void'].includes(administration[2])?'charges':'overview',saved:administration[2]}));
        }catch(issue){if(!(issue instanceof Problem))throw issue;issueText=issue.message;if(panel.view!=='wallet')panel.view=['payment','charge','void'].includes(administration[2])?'charges':administration[2]==='reverse'?'payments':panel.view;return view(issue.status);}
        requireThat(!administration[2],'Página no encontrada.',404);
        company=companyFor(db,actor,company.id);
        return view();
      }
      if(path==='/account/provider') {
        requireAgency(actor);
        if(method==='GET')return render({title:'Datos de Lúmina',body:legalProfilePage(actor,legalProfile(db))});
        try{saveLegalProfile(db,actor,data);return redirect(res,'/account');}
        catch(issue){if(!(issue instanceof Problem))throw issue;return render({title:'Revisa los datos',body:legalProfilePage(actor,data,issue.message)},issue.status);}
      }
      const showWalletPlans=(context=null,selectionError='',status=200)=>{
        if((ownerWallet?ownerWallet.trial && (ownerWallet.key.startsWith('TRIAL_')||ownerWallet.key==='SYNCING'):inTrial(db,company?.id))){
          const calendar=db.get('SELECT revision,sent FROM wallet_calendar_sync WHERE company_id=?',company.id);
          return render({title:'Mi suscripción de Wallet',body:walletCheckoutPage({actor,company,status:ownerWallet,trial:ownerWallet?.trial??trialChoice(db,company.id),plans:withEligibility(db,company.id,listPlans(db,false,company.id,{afterTrial:true}).filter(p=>p.term==='MONTHLY'&&walletLine(p)),walletRead?.account?.membership,{afterTrial:true}),
          booked:contractsFor(db,company.id,{walletSince:localDay()}).filter(c=>c.starts_on>localDay()),orders:openWalletOrders(db,company.id),account:walletRead?.account,error:selectionError,
          pending:!!calendar&&calendar.sent<calendar.revision,pauseRevision:calendar?.revision??0})},status);
        }
        const {account}=context||{};
        const filter=['wallet','packages'].includes(target.searchParams.get('offers'))?target.searchParams.get('offers'):'all';
        const plans=withEligibility(db,company.id,listPlans(db,false,company?.id),account?.membership);
        const orders=openWalletOrders(db,company.id);
        return render({title:'Mi suscripción de Wallet',body:walletCheckoutPage({actor,company,...context,status:ownerWallet,plans,orders,filter,selectionError})},status);
      };
      if(path.startsWith('/plans/wallet')) {
        requireOwner(actor);company=companyFor(db,actor);
        const refreshOwner=()=>{
          actor=getSession(db,cookie);
          requireThat(actor?.kind==='OWNER'&&actor.company_id===company.id&&equal(actor.csrf,data._csrf),'Tu sesión cambió. Vuelve a ingresar.',403);
        };
        if(path==='/plans/wallet/choice' && method==='POST'){
          const review=await commercialTurn(company.id,async()=>{
            const {choice}=data;
            requireThat(['start','stop','later'].includes(choice),'Elige una opción.');
            if(choice==='start'){
              refreshOwner();
              requireOperating(db,company.id);
              const trial=trialChoice(db,company.id);
              requireThat(trial.available,'La prueba gratuita terminó. Elige tu plan para continuar.',409);
              // A stale pre-upgrade form cannot start a new trial or authorize a charge.
              if(!trial.used)return 'choose-plan';
              const account=await wallets.prepareActivation(actor);
              const signed=account?.membership?.plan?.walletAgreement;
              if(nativeConsent(signed)){
                db.run('INSERT INTO wallet_choices(company_id,legacy_until) VALUES(?,?) ON CONFLICT(company_id) DO UPDATE SET legacy_until=coalesce(wallet_choices.legacy_until,excluded.legacy_until)',company.id,signed.activationOn);
                throw new Problem('Tu negocio ya tuvo una suscripción de Wallet. Revisa tu plan en Mi suscripción.',409);
              }
            }
            refreshOwner();
            requireOperating(db,company.id);
            if(choice==='stop'){
              try{pauseTrial(db,actor,data);}
              catch(issue){
                if(issue instanceof Problem && [400,409].includes(issue.status))return issue;
                throw issue;
              }
            }else setChoice(db,actor,choice);
            if(choice!=='later')await syncCalendars(db,wallets.controlRemote,company.id);
          });
          if(review==='choose-plan')return redirect(res,'/plans/wallet#after-trial');
          if(review)return render({title:'Revisa la pausa de Wallet',body:card('Revisa la pausa de Wallet','<p>'+esc(review.message)+'</p>'+localLink('/plans/wallet#wallet-changes','Ver mi suscripción','btn'))},review.status);
          const syncing=db.get('SELECT 1 FROM wallet_calendar_sync WHERE company_id=? AND sent<revision',company.id);
          return redirect(res,data.choice==='later'?'/home':data.choice==='start'&&!syncing?'/wallet':'/plans/wallet');
        }
        if(path==='/plans/wallet/stop'&&method==='POST') {
          requireThat(data.confirm==='yes','Confirma que deseas detener la renovación.');
          // Older open forms never displayed a binding period. Show the current decision first.
          if(!data.intent && !data.until)return redirect(res,'/plans/wallet?review=stop#wallet-changes');
          requireThat(['renewal','change'].includes(data.intent) && /^\d{4}-\d{2}-\d{2}$/.test(data.until||''),'Vuelve a revisar el período de tu plan.',400);
          try {
            await commercialTurn(company.id,async()=>{
              refreshOwner();
              db.transaction(()=>stopReviewedSchedule(db,actor,data.schedule,localDay(),{intent:data.intent,until:data.until}));
              await syncCalendars(db,wallets.controlRemote,company.id);
            });
          } catch(issue) {
            if(!(issue instanceof Problem) || issue.status!==409)throw issue;
            return render({title:'Revisa las fechas de tu plan',body:card('El período de tu plan cambió','<p>Tu solicitud no modificó la suscripción. Consulta las nuevas fechas antes de decidir.</p>'+localLink('/plans/wallet#wallet-changes','Ver mi suscripción','btn'))},409);
          }
          return redirect(res,'/plans/wallet');
        }
        if(path==='/plans/wallet/resume'&&method==='POST') {
          await commercialTurn(company.id,async()=>{
            requireThat(data.confirm==='yes','Confirma la activación.');
            let nativeUntil=null;
            const hasAgreement=async()=>{
              if(trialChoice(db,company.id).enabled)return true;
              if(paidWallet(db,company.id))return true;
              if(!company.loyalty_tenant)return false;
              const status=await wallets.subscription(actor);
              nativeUntil=status.endsOn||status.coveredUntil;
              return nativeConsent(status.agreement) && nativeUntil>localDay();
            };
            requireThat(await hasAgreement(),'No hay un acuerdo Wallet vigente. Elige una oferta publicada.',409);
            await wallets.prepareActivation(actor);
            actor=getSession(db,cookie);requireThat(actor&&equal(actor.csrf,data._csrf),'Tu sesión cambió.',403);
            requireThat(await hasAgreement(),'El acuerdo cambió. Revisa tus servicios.',409);
            if(nativeUntil)db.run('INSERT INTO wallet_choices(company_id,legacy_until) VALUES(?,?) ON CONFLICT(company_id) DO UPDATE SET legacy_until=excluded.legacy_until',company.id,nativeUntil);
            beginService(db,actor,'WALLET');completeWalletActivation(db,actor);
          });
          return redirect(res,'/wallet');
        }
        // Historical signed subscriptions remain readable/cancellable. No new fixed
        // price subscription is offered alongside the agency's published catalogue.
        if(path==='/plans/wallet/accept')throw new Problem('La contratación de Wallet ahora usa las ofertas publicadas en Paquetes y servicios. Revisa y confirma tu selección allí.',409);
        if(path==='/plans/wallet/cancel'&&method==='POST') {
          requireThat(/^[0-9a-f-]{36}$/i.test(data.requestKey||''),'Recarga el formulario antes de continuar.');
          await commercialTurn(company.id,()=>wallets.subscription(actor,'cancel',{expectedVersion:Number(data.version),confirmed:data.confirm==='yes'},data.requestKey));
          return redirect(res,'/plans/wallet/legacy');
        }
        requireThat(method==='GET','Acción no encontrada.',404);
        if(['/plans/wallet/legacy','/plans/wallet/terms'].includes(path)) {
          requireThat(company.loyalty_tenant,'No hay un acuerdo anterior de Wallet.',404);
          const status=await wallets.subscription(actor);
          requireThat(status.accepted||status.legacy,'No hay un acuerdo anterior de Wallet. Elige una oferta publicada.',404);
          if(path==='/plans/wallet/terms') {
            requireThat(status.agreement&&!target.searchParams.has('offer'),'No hay condiciones aceptadas para descargar.',409);
            res.setHeader('Content-Disposition','attachment; filename="condiciones-wallet-lumina.txt"');
            return send(res,200,status.agreement.terms,'text/plain; charset=utf-8');
          }
          return render({title:'Tu acuerdo Wallet',body:subscriptionPage(actor,status,null,'',serviceState(db,company.id,'WALLET')==='ACTIVE')});
        }
        if(path==='/plans/wallet/calendar.ics'){
          requireThat(!target.searchParams.has('company')||target.searchParams.get('company')===company.id,'Este calendario pertenece al dueño del negocio.',403);
          const file=walletCalendar(ownerWallet,company.name);
          res.setHeader('Content-Disposition','attachment; filename="lumina-wallet.ics"');
          return send(res,200,file,'text/calendar; charset=utf-8');
        }
        if(path==='/plans/wallet/status')return json(res,200,walletStatusView(ownerWallet));
        requireThat(['/plans/wallet','/plans/wallet/state'].includes(path),'Página no encontrada.',404);
        if(ownerWallet.trial && (ownerWallet.key.startsWith('TRIAL_')||ownerWallet.key==='SYNCING')){
          const trial=ownerWallet.trial;
          if(path==='/plans/wallet/state'){
            const description=trial.used?(trial.enabled?'Prueba gratuita hasta el ':'Prueba en pausa. Último día gratis, el ')+trialDate(trial.lastDay):'Primer mes de Wallet gratis';
            return json(res,200,{subscription:walletStatusView(ownerWallet),active:ownerWallet.canOpen,kind:'TRIAL',reminder:walletTrialReminder(trial,ownerWallet.today,ownerWallet.scheduledName),endsBefore:trial.endsBefore,description});
          }
          return showWalletPlans();
        }
        const context=await walletPlanContext(db,wallets,actor,company,walletRead,{showOutlook:path==='/plans/wallet'&&!actor.businessBlocked});
        const {contracts,booked,active,legacy,error,account,pending}=context;
        if(path==='/plans/wallet/state') {
          if(error)return json(res,503,{subscription:walletStatusView(ownerWallet),description:error});
          const reminder=walletPaymentReminder(account);
          const description=reminder?reminder.title:contracts.length?'Wallet incluida en '+contracts.map(c=>c.name).join(', '):active?'Wallet activa':legacy?'Tu acuerdo anterior se conserva.':'Elige un plan para activar Wallet.';
          return json(res,200,{subscription:walletStatusView(ownerWallet),active:ownerWallet.canOpen,reminder,kind:contracts.length?'CATALOG':legacy?'LEGACY':'NONE',description});
        }
        return showWalletPlans(context,target.searchParams.get('review')==='stop'?'Revisa el período y confirma tu decisión con las fechas actuales.':'');
      }
      if (['/wallet/connect','/wallet/disconnect','/team/loyalty/link','/wallet/link'].includes(path))throw new Problem('El acceso ahora usa tu cuenta de Lúmina. Abre Wallet.',410);
      if(path==='/wallet/access'&&method==='GET') {
        requireOwner(actor);company=companyFor(db,actor,target.searchParams.get('company'));
        const blocked=db.all("SELECT w.account_id,a.name,a.revision FROM wallet_access w JOIN accounts a ON a.id=w.account_id WHERE w.company_id=? AND w.status='BLOCKED' AND a.active=1 AND a.kind IN ('OWNER','COLLABORATOR')",company.id);
        return render({title:'Accesos de Wallet',body:walletPage({actor,company,blocked})});
      }
      if(path==='/wallet/repair'&&method==='POST'){requireOwner(actor);company=companyFor(db,actor,target.searchParams.get('company'));await wallets.repair(actor,company,data);return redirect(res,'/wallet');}
      if (path==='/wallet' && method==='GET') {
        requireThat(can(actor,'WALLET'),'No tienes permiso para consultar Wallet.',403);
        if(actor.kind!=='AGENCY'||target.searchParams.get('company'))company=companyFor(db,actor,target.searchParams.get('company'));
        let information=null,error='';
        if(company)actor={...actor,wallet_company:company.id};
        if(actor.kind==='AGENCY'||actor.kind==='OWNER'||walletSections(actor).length)try{
          information=await wallets.summary(actor);
          if(company)company=companyFor(db,actor,company.id);
        }catch(issue){if(!(issue instanceof Problem))throw issue;error=issue.message;}
        const companies=actor.kind==='AGENCY'&&!company?db.all('SELECT id,name FROM companies ORDER BY name,id'):[];
        const contact=company?db.get("SELECT a.name,c.phone FROM accounts a JOIN companies c ON c.id=a.company_id WHERE c.id=? AND a.kind='OWNER'",company.id):null;
        return render({title:'Wallet',description:'Tarjetas, promociones y clientes de tu negocio.',
          body:walletPage({actor,company,contact,companies,data:information,error,blocked:actor.kind==='OWNER'&&company?db.all("SELECT w.account_id,a.name,a.revision FROM wallet_access w JOIN accounts a ON a.id=w.account_id WHERE w.company_id=? AND w.status='BLOCKED' AND a.active=1 AND a.kind IN ('OWNER','COLLABORATOR')",company.id):[]})});
      }
      if (method==='GET' && ['/dashboard','/production','/agency-calendar'].includes(path)) {
        if(path==='/dashboard'&&actor.kind!=='AGENCY')return redirect(res,'/home');
        requireAgency(actor);
        if(path==='/production')return render({title:'Producción',description:'Busca trabajos por cliente, servicio o etapa.',body:agencyProduction(agencyProductionData(db,actor,target.searchParams))});
        if(path==='/agency-calendar')return render({title:'Agenda',body:workdayAgenda({actor,data:agendaData(db,actor,null,target.searchParams),url:pathFor(actor,null),global:true})});
        const instant=now();
        const visits=db.all(`SELECT v.*,r.title,c.name AS company_name FROM visits v JOIN requests r ON r.id=v.request_id AND r.company_id=v.company_id
          JOIN companies c ON c.id=v.company_id WHERE ${operatingSql()} AND v.status='SCHEDULED' AND r.status<>'CANCELLED' AND v.starts_at>=? ORDER BY v.starts_at,v.id LIMIT 5`,instant);
        const inboxRecent=inboxRows(recentCases(db,actor,null,6),actor,null,pathFor(actor,null));
        const counts=db.get(`SELECT (SELECT count(*) FROM companies c WHERE ${operatingSql('c.id')}) AS companies,(SELECT count(*) FROM companies c WHERE approved=0 AND ${operatingSql('c.id')}) AS pending,
          (SELECT count(*) FROM requests r WHERE ${operatingSql()} AND status NOT IN ('CANCELLED','DELIVERED')) AS open,((SELECT count(*) FROM pieces WHERE status='DELIVERED')+(SELECT count(*) FROM courtesy_deliveries WHERE request_id IS NULL)) AS delivered,
          (SELECT count(*) FROM requests r WHERE NOT ${operatingSql()} AND status NOT IN ('CANCELLED','DELIVERED')) AS blocked,
          (SELECT count(*) FROM visits v JOIN requests r ON r.id=v.request_id AND r.company_id=v.company_id WHERE ${operatingSql()} AND v.status='SCHEDULED' AND r.status<>'CANCELLED' AND v.starts_at<?) AS missed,
          (SELECT count(*) FROM visits v JOIN requests r ON r.id=v.request_id AND r.company_id=v.company_id WHERE ${operatingSql()} AND v.status='SCHEDULED' AND r.status<>'CANCELLED' AND v.starts_at>=?) AS visits`,instant,instant);
        const pipeline=db.all(`SELECT status,count(*) AS count FROM requests r WHERE ${operatingSql()} GROUP BY status`);
        counts.inbox=inboxSummary(db,actor,null);
        return render({title:'Jornada de la agencia',requestSummary:counts.inbox,body:agencyOverview({counts,pipeline,visits,inboxRecent,pinned:tasksFor(actor).pinned})});
      }
      if(method==='GET' && path.startsWith('/channels/')) {
        const channel=path.slice('/channels/'.length).toUpperCase();requireThat(Object.hasOwn(channels,channel),'Área no encontrada.',404);
        requireThat(can(actor,channel),'No tienes acceso a esta área.',403);
        if(actor.kind!=='AGENCY'||target.searchParams.get('company'))company=companyFor(db,actor,target.searchParams.get('company'));
        return redirect(res,pathFor(actor,company)(socialChannels.includes(channel)?'/content':channel==='WALLET'?'/wallet':'/services/'+channel.toLowerCase()));
      }
      if(method==='GET'&&path==='/content/recording') {
        requireAccess(actor,'SOCIAL','REQUEST');company=companyFor(db,actor);
        return render({layout:'content',contentView:'calendar',title:'Solicitar una grabación',body:card('Coordinemos la visita',recordingForm(actor,pathFor(actor,company),company.phone))});
      }
      if(method==='GET'&&path==='/content') {
        requireAccess(actor,'SOCIAL');
        if(actor.kind!=='AGENCY'||target.searchParams.get('company'))company=companyFor(db,actor,target.searchParams.get('company'));
        const url=pathFor(actor,company);
        if(target.searchParams.has('platform'))return redirect(res,url('/content'));
        const data=contentData(db,actor,company,target.searchParams);
        const agendaParams=new URLSearchParams(target.searchParams);agendaParams.set('view',target.searchParams.get('period')||'upcoming');
        const calendar=data.view==='calendar'?agendaData(db,actor,company?.id||null,agendaParams,true):null;
        const metricsHtml=data.view==='metrics'&&company?metricsPage(actor,url,analytics(db,actor,company.id,
          {from:target.searchParams.get('from'),to:target.searchParams.get('to')}),'/content'):'';
        return render({layout:'content',contentView:data.view,title:data.view==='overview'?'Tu espacio de contenido':data.title,description:data.view==='corrections'?'': 'De la idea a la entrega, en un solo lugar.',body:contentPage({actor,company,url,data,metricsHtml,calendar,plans:actor.kind==='OWNER'?listPlans(db,false,company?.id):[],contracts:actor.kind==='OWNER'&&company?contractsFor(db,company.id):[]})});
      }
      if(method==='GET'&&path.startsWith('/services/')) {
        const channel=path==='/content'?'SOCIAL':path.slice('/services/'.length).toUpperCase();
        requireThat(['SOCIAL','MAPS','WEB','BRAND'].includes(channel),'Área no encontrada.',404);requireAccess(actor,channel);
        if(actor.kind!=='AGENCY'||target.searchParams.get('company'))company=companyFor(db,actor,target.searchParams.get('company'));
        if(channel==='SOCIAL') return redirect(res,pathFor(actor,company)('/content'));
        const policy=requestAccessSql(actor);
        const rows=db.all(`SELECT r.*,${requestProgressSql},${requestBusinessSql},c.name AS company_name FROM requests r JOIN companies c ON c.id=r.company_id WHERE ${company?'1=1':operatingSql()} AND r.channel=? AND ${policy.sql}
          AND (? IS NULL OR r.company_id=?)
          ORDER BY r.created_at DESC,r.id LIMIT 100`,channel,...policy.params,company?.id||null,company?.id||null);
        return render({title:areas[channel],description:channel==='SOCIAL'?'Solicitudes, producción y entregas en un solo lugar.':'Servicios, proyectos y seguimiento.',
          body:channelWorkspace(channel,rows,pathFor(actor,company),Boolean(company)&&can(actor,channel,'REQUEST'),actor,company)});
      }
      if (path==='/account' && method==='GET') return render(accountView({notice:target.searchParams.get('contact')==='saved'?'Teléfono guardado.':target.searchParams.get('state')==='password'?'Contraseña actualizada.':target.searchParams.get('state')==='sessions'?'Se cerraron tus otras sesiones.':''}));
      if (path==='/account/sessions/close' && method==='POST') {
        db.run('DELETE FROM sessions WHERE account_id=? AND digest<>?',actor.id,actor.session_id);
        return redirect(res,'/account?state=sessions');
      }
      if (path==='/account/password' && method==='POST') {
        try {
          limit(db,'account-password:'+actor.id,6);
          requireThat(data.confirmation===data.password,'Las contraseñas nuevas no coinciden.');
          await changePassword(db,actor,data);
          return startSession(actor.id,'/account?state=password');
        } catch(error) {
          if(!(error instanceof Problem))throw error;
          return render(accountView({error:error.message}),error.status);
        }
      }
      if(path==='/businesses/follow-up/contact'&&method==='POST'){
        requireAgency(actor);
        await recordContact(db,wallets,actor,data);
        return redirect(res,'/businesses/follow-up?'+new URLSearchParams({view:data.kind,q:String(data.q||'').slice(0,100),page:/^\d{1,5}$/.test(data.page)?data.page:'0'})+'#case-'+(data.kind==='courtesy'?data.case_id:data.company));
      }
      if(path==='/finance'||path==='/finance.csv'){
        requireAgency(actor);
        requireThat(method==='GET','Los informes son de solo lectura.',405);
        requireThat(!target.searchParams.has('company')&&!req.headers['x-lumina-company'],'Abre Finanzas desde la agencia.',403);
        const report=await agencyFinance(db,wallets,actor,target.searchParams);
        const fresh=getSession(db,cookie);
        requireThat(fresh?.kind==='AGENCY'&&fresh.id===actor.id&&fresh.revision===actor.revision,'La sesión de la agencia cambió.',403);
        if(path==='/finance.csv'){
          const csv=financeCsv(report);
          res.setHeader('Content-Disposition','attachment; filename="lumina-'+report.year+'-'+(report.month||'anual')+'-'+report.currency+'.csv"');
          return send(res,200,csv,'text/csv; charset=utf-8');
        }
        return render({title:'Finanzas',body:financePage(report)});
      }
      if(path==='/businesses/wallet-collections'){
        requireAgency(actor);
        requireThat(method==='GET','Esta consulta es de solo lectura.',405);
        const scopes=[...target.searchParams.getAll('company'),req.headers['x-lumina-company']].filter(Boolean);
        requireThat(scopes.every(id=>isId(id) && id===scopes[0]),'Elige un solo negocio para consultar.',400);
        const info=await agencyCollections(db,wallets,actor,target.searchParams,scopes[0]);
        const fresh=getSession(db,cookie);
        requireThat(fresh?.kind==='AGENCY' && fresh.id===actor.id && fresh.revision===actor.revision,'La sesión de la agencia cambió.',403);
        return render({title:'Cobros pendientes de Wallet',body:collectionListPage(info)});
      }
      if(path==='/businesses/wallet-outlook'||path==='/businesses/follow-up'){
        requireAgency(actor);
        requireThat(method==='GET','Esta consulta es de solo lectura.',405);
        const forecast=path.endsWith('wallet-outlook');
        const info=forecast?await agencyCut(db,wallets,actor,target.searchParams):await followUp(db,wallets,actor,target.searchParams);
        actor=getSession(db,cookie);requireThat(actor?.kind==='AGENCY','La sesión de la agencia cambió.',403);
        return render({title:forecast?'Cierre y previsión de Wallet':'Seguimiento de negocios',body:forecast?agencyOutlookPage(info):followUpPage(info,actor)});
      }
      if (path==='/businesses' && method==='GET') {
        requireAgency(actor);
        return render({title:'Clientes',body:businessDirectoryPage(businessDirectory(db,actor,target.searchParams))});
      }
      if (path==='/teams') {
        if(actor.kind==='OWNER'&&method==='GET')return redirect(res,'/team');
        requireAgency(actor);
        requireThat(method==='GET','La consulta de equipos es de solo lectura.',405);
        const directory=consultTeams(db,actor,target.searchParams);
        company=directory.company;
        return render({title:'Equipos y roles',body:teamsConsultationPage(directory)});
      }
      const calendarDownload=/^\/calendar\/visits\/([^/]+)\.ics$/.exec(path);
      if(calendarDownload) {
        requireThat(method==='GET','Descarga no disponible para esta acción.',405);
        const selected=actor.kind==='AGENCY'?target.searchParams.get('company'):actor.company_id;
        const visit=calendarVisit(db,actor,selected,calendarDownload[1]);
        res.setHeader('Content-Disposition','attachment; filename="recording-'+visit.id+'.ics"');
        return send(res,200,visitCalendar(visit),'text/calendar; charset=utf-8');
      }
      const companyId = target.searchParams.get('company');
      if(path==='/team'||path.startsWith('/team/')||path==='/plans/assistant'||path==='/plans/assistant/stop')requireOwner(actor);
      const catalog = ['/plans','/plans/withdraw','/plans/new'].includes(path);
      if (actor.kind==='AGENCY' && !companyId && !catalog) {
        if (method==='GET' && path==='/home') return redirect(res,'/dashboard');
        throw new Problem('Selecciona un negocio desde Clientes.',404);
      }
      if (actor.kind!=='AGENCY' || companyId) company = companyFor(db,actor,companyId);
      const url = pathFor(actor,company);
      if(['/attention','/attention/seen','/attention/new'].includes(path)) {
        requireThat(actor.kind!=='AGENCY','Esta bandeja corresponde al negocio.',403);
        const mutation=path!=='/attention';
        requireThat(method===(mutation?'POST':'GET'),'Acción no disponible.',405);
        const params=mutation?new URLSearchParams(data):target.searchParams;
        const filters=notificationFilters(params);
        let account=walletRead?.account,billingUnavailable=walletRead?.unavailable||false;
        if(mutation && actor.kind==='OWNER' && company.loyalty_tenant) {
          try{account=await wallets.statusAccount(actor,{transferUpdates:true});}
          catch(error){if(!(error instanceof Problem) || error.status===403)throw error;billingUnavailable=true;}
        }
        actor=getSession(db,cookie);
        requireThat(actor&&actor.kind!=='AGENCY'&&actor.company_id===company.id,'Tu sesión cambió. Ingresa nuevamente.',403);
        requireOperating(db,company.id);
        if(mutation){
          requireThat(equal(actor.csrf,data._csrf),'Tu sesión cambió. Ingresa nuevamente.',403);
          if(billingUnavailable && (data.key==='payments:balance' || data.key?.startsWith('transfers:')))throw new Problem('No pudimos consultar tu cuenta. Vuelve a intentar en unos minutos.',503);
          (path==='/attention/seen'?seeNotification:reopenNotification)(db,actor,company.id,data,account);
          if(data.from==='home' && data.key.startsWith('transfers:'))return redirect(res,'/home');
          const result=notifications(db,actor,company.id,params,account);
          return redirect(res,notificationReturn({...filters,page:result.page}));
        }
        return render({title:'Pendientes',description:'Lo que necesita tu atención.',body:attentionPage({actor,data:{...notifications(db,actor,company.id,target.searchParams,account),billingUnavailable},url})});
      }
      if (path==='/home' && method==='GET') {
        if(!actor.welcome_done)return redirect(res,'/welcome');
        if(actor.kind==='AGENCY'&&actor.businessBlocked)return render({title:'Historial del negocio',
          body:card('Información conservada',`<p>Consulta las solicitudes y entregas anteriores de ${esc(company.name)}.</p><div class="actions">${localLink(url('/requests'),'Ver solicitudes','btn')}${localLink(url('/content',{view:'deliveries'}),'Ver entregas','btn secondary')}${localLink(url('/calendar',{view:'blocked'}),'Ver visitas detenidas','btn secondary')}</div>`) });
        const groups = requestCounts(db,actor,company.id);
        const policy=requestAccessSql(actor);
        const videos=db.all(`SELECT ${promoUnits} AS quantity,(SELECT count(*) FROM pieces p WHERE p.company_id=r.company_id AND p.request_id=r.id AND p.status='DELIVERED') AS delivered
          FROM requests r WHERE r.company_id=? AND ${policy.sql} AND r.service IN ('VIDEO','REEL','SHORT') AND r.type<>'VISIT' AND r.status<>'CANCELLED'
          UNION ALL SELECT 0 AS quantity,1 AS delivered FROM courtesy_deliveries WHERE company_id=? AND request_id IS NULL AND ?<>'COLLABORATOR'`,company.id,...policy.params,company.id,actor.kind);
        const visits=dayVisits(db,actor,company.id);
        const upcoming=visits[0]?.total??0;
        const catalog=actor.kind==='AGENCY'?null:tasksFor(actor);
        const counterAvailable=catalog?.tasks.some(task=>task.key==='counter')??false;
        const summary=actor.kind==='AGENCY'?null:inboxSummary(db,actor,company.id);
        const recent=summary?inboxRows(recentCases(db,actor,company.id),actor,company,url):'';
        const aiFolder=actor.kind==='OWNER'?caseFolder(db,actor,company.id,'ai',company.id):null;
        const overview=actor.kind==='AGENCY'?null:businessOverview(db,actor,company.id);
        const progress=ownerAssistantStatus(db,actor,assistant);
        const day=overview?{visits,...dayActivity(db,actor,company.id,overview),attention:attentionToday(db,actor),
          ...(actor.kind==='OWNER'?{model:ownerServiceModel(db,actor,ownerWallet,progress),walletRead}:{})}:null;
        return render({title:actor.kind==='AGENCY'?'Información del negocio':'Mi negocio',salutation:day?greeting(actor.name):'',
          assistantStatus:!aiFolder||aiFolder==='inbox'?progress:null,requestSummary:summary,
          body:homePage({actor,company,url,groups,recent,summary,upcoming,cash:counterAvailable?cash:null,walletEntry:actor.kind==='OWNER'?{...walletHomeEntry(db,company),counterAvailable,...(ownerWallet?{hasStatus:true,statusKey:ownerWallet.key}: {})}:null,overview,day,
            transfers:homeTransferNotices(db,actor,walletRead?.account),pinned:catalog?.pinned,
            videoRequested:videos.reduce((sum,row)=>sum+row.quantity,0),videoDelivered:videos.reduce((sum,row)=>sum+row.delivered,0)})});
      }
      if (path==='/businesses/verify' && method==='POST') {
        approveCompany(db,actor,company);
        return redirect(res,url('/home'));
      }
      if(method==='GET'&&path.startsWith('/management')) {
        if(path==='/management/reports'&&actor.kind==='COLLABORATOR') {
          requireThat(canReadFidelityReport(actor),'Tu acceso no incluye informes de fidelización.',403);
          const days=target.searchParams.get('days')||'30';requireThat(['7','30','90','365'].includes(days),'Período inválido.');
          const result=await wallets.proxy(actor,'/api/staff/metrics',{query:'?days='+days,surface:'management'});
          requireThat(result.status===200,'No se pudo consultar el informe.',result.status);
          return render({title:'Informes de fidelización',body:walletReportPage(JSON.parse(result.bytes))});
        }
        requireOwner(actor);
        if(path==='/management')return render({title:'Administración',body:managementPage()});
        if(path==='/management/view') {
          const section=target.searchParams.get('section');requireThat(Object.hasOwn(managementSections,section),'Sección no disponible.',404);
          await wallets.validate(actor);return send(res,200,versionedPage(managementDocument(actor,company,section),sourceAssets));
        }
        const slug=path.slice('/management/'.length);requireThat(Object.hasOwn(managementTitles,slug),'Sección no disponible.',404);
        return render({title:managementTitles[slug],description:'Administración del negocio desde Lúmina.',body:managementFramePage(slug,target.searchParams)});
      }
      if(path==='/team'||path.startsWith('/team/'))return await teamRoutes({db,bridge,wallets,actor,company,path,method,data,
        query:target.searchParams,render,redirect:location=>redirect(res,location),freshActor:()=>getSession(db,cookie)});
      if(path==='/requests/new'&&method==='GET') {
        requireThat(actor.kind!=='AGENCY','Las solicitudes las realiza el negocio.',403);
        const area=target.searchParams.get('area')||'';
        if(area==='AI'){
          requireOwner(actor);
          const existing=db.get('SELECT review_state FROM assistant_profiles WHERE company_id=?',company.id);
          if(existing)return redirect(res,'/assistant');
          return render({title:'Solicitar Lúmina IA',omitCourtesy:true,body:card('Atención por WhatsApp',form('/services/activate',actor,hidden('service','AI')+button('Preparar ficha de Lúmina IA')))});
        }
        requireThat(!area||Object.hasOwn(areas,area),'Servicio no disponible.',404);
        if(area)requireAccess(actor,area,'REQUEST');
        return render({layout:area==='SOCIAL'?'content':undefined,contentView:'requests',title:'Nueva solicitud',body:newRequestPage({actor,url,area,values:{phone:company.phone},plans:actor.kind==='OWNER'?listPlans(db,false,company?.id):[],contracts:actor.kind==='OWNER'?contractsFor(db,company.id):[]})});
      }
      if (path==='/requests'&&method==='POST') {
          try {
            const id = createRequest(db,actor,company,data);
            return redirect(res,url('/requests/'+id));
          } catch(issue) {
            if(issue instanceof Problem && [400,409].includes(issue.status) && actor.kind==='OWNER' && data.campaign==='DECEMBER_VIDEO'){
              return render(decemberVideosPage(actor,company,data,issue.message),issue.status);
            }
            if(!(issue instanceof Problem)||![400,409].includes(issue.status)||actor.kind==='AGENCY'||!Object.hasOwn(areas,data.channel)||!can(actor,data.channel,'REQUEST')||data.type==='PLAN')throw issue;
            return render({layout:data.channel==='SOCIAL'?'content':undefined,contentView:'requests',title:'Revisa tu solicitud',body:newRequestPage({actor,url,area:data.channel,plans:actor.kind==='OWNER'?listPlans(db,false,company?.id):[],contracts:actor.kind==='OWNER'?contractsFor(db,company.id):[],values:data,error:issue.message})},issue.status);
          }
      }
      const requestMatch = path.match(/^\/requests\/([^/]+)(.*)$/);
      if (requestMatch && isId(requestMatch[1])) {
        const [,requestId,rest] = requestMatch;
        const request = getRequest(db,actor,company.id,requestId);
        if (method==='GET' && !rest) return render(getRequestPage(db,actor,company,url,request,null,target.searchParams));
        const fileMatch=rest.match(/^\/files\/([^/]+)$/);
        if(method==='GET'&&fileMatch&&isId(fileMatch[1])) {
          const file=db.get('SELECT f.* FROM content_files f JOIN pieces p ON p.id=f.piece_id AND p.company_id=f.company_id WHERE f.id=? AND f.company_id=? AND p.request_id=?',fileMatch[1],company.id,request.id);
          requireThat(file,'Archivo no encontrado.',404);requireThat(fileStore,'Las entregas no están disponibles.',503);
          return await fileStore.serve(req,res,file);
        }
        if (method==='POST') {
          const pieceMatch = rest.match(/^\/pieces\/([^/]+)\/(edit|review|evidence|publication|measure|comment|track|resolve)$/);
          let commentId;
          try {
            if (Object.hasOwn(operations,rest)) operations[rest](db,actor,company,request,data);
            else if (pieceMatch && isId(pieceMatch[1])) {
              const piece = getPiece(db,company.id,request.id,pieceMatch[1]);
              const action=pieceMatch[2], result=pieceOperations[action](db,actor,company,request,piece,data);
              if(['comment','track','resolve'].includes(action))commentId=result;
            } else throw new Problem('Acción no encontrada.',404);
          } catch(issue) {
            // Access failures keep the generic response; only an authorized form
            // can recover its values, against a fresh, tenant-scoped request.
            if (!(issue instanceof Problem) || ![400,409].includes(issue.status)) throw issue;
            const latest=getRequest(db,actor,company.id,request.id);
            return render(getRequestPage(db,actor,company,url,latest,{action:rest,values:data,error:issue.message},target.searchParams),issue.status);
          }
          if(commentId){
            const context=correctionContext(target.searchParams,actor);
            const params=context?.comment===commentId?context:{comment:commentId};
            return redirect(res,url('/requests/'+request.id,params)+'#comment-'+commentId);
          }
          const anchor=pieceMatch?'#piece-'+pieceMatch[1]:rest.startsWith('/visits')?'#visits':rest==='/quote'||rest==='/accept'?'#quote':rest==='/pieces'?'#deliverables':'#details';
          return redirect(res,url('/requests/'+request.id)+anchor);
        }
      }
      if (path==='/calendar' && method==='GET') {
        requireThat(Object.keys(channels).some(key=>can(actor,key)),'Tu acceso no incluye agenda.',403);
        return render({title:'Agenda',body:workdayAgenda({actor,data:agendaData(db,actor,company.id,target.searchParams),url})});
      }
      if (path.startsWith('/plans')) {
        requireThat(actor.kind!=='COLLABORATOR','Tu acceso no incluye contratos ni precios.',403);
        if(path==='/plans/assistant'||path==='/plans/assistant/stop'){
          requireOwner(actor);
          requireThat(actor.company_id===company?.id&&!target.searchParams.has('company')&&!req.headers['x-lumina-company'],'Abre el consumo desde tu negocio.',403);
          const stop=path.endsWith('/stop');
          let issue;
          if(method==='POST'){
            try{
              requireThat(stop,'Esta oferta ya no está disponible. Revisa el consumo y configura cada canal desde Lúmina IA.',409);
              db.transaction(()=>stopAssistant(db,actor,data));
              return redirect(res,'/plans/assistant?saved=stopped');
            }catch(error){
              if(!(error instanceof Problem&&[400,409].includes(error.status)))throw error;
              issue=error;
            }
          }else requireThat(!stop&&method==='GET','Acción no disponible.',405);
          const plan=assistantPlan(db,company.id);
          const usage=usageReport(db,company.id,plan.day);
          const history=db.all(`SELECT a.*,
            (SELECT group_concat(m.channel) FROM assistant_metered_channels m
              WHERE m.company_id=a.company_id AND m.agreement_id=a.id) channels,
            (SELECT m.terms FROM assistant_metered_channels m
              WHERE m.company_id=a.company_id AND m.agreement_id=a.id AND m.id<>a.id) additional,
            (SELECT count(*) FROM assistant_charges c WHERE c.agreement_id=a.id AND c.invoice_id IS NOT NULL) issued,
            (SELECT sum(amount_minor) FROM assistant_charges c WHERE c.agreement_id=a.id AND c.invoice_id IS NULL) pending
            FROM assistant_agreements a WHERE company_id=? ORDER BY a.accepted_at DESC,a.rowid DESC`,company.id);
          const saved=target.searchParams.get('saved');
          const notice=saved==='stopped'&&history[0]?.stops_before?'Renovación detenida.':'';
          return render(assistantPlanPage(actor,company,plan,usage,history,issue?'':notice,issue?.message),issue?.status||200);
        }
        if(path==='/plans/combine'){
          requireOwner(actor);
          const input=method==='GET'?Object.fromEntries(target.searchParams):data;
          try {
            if(method==='POST'){
              acceptSelection(db,actor,company,input);
              return redirect(res,'/plans?view=agreements#service-payments');
            }
            const review=reviewSelection(db,actor,company,input);
            return render({title:'Revisa tu selección',omitCourtesy:true,walletStatusBelow:true,body:selectionReview(actor,company,review)});
          } catch(issue){
            if(!(issue instanceof Problem)||![400,409].includes(issue.status))throw issue;
            const pick=decodePick(input.pick)?.pick;
            const back='/plans?kind=mix'+(pick?'&pick='+pick:'')+'#prices';
            return render({title:'Revisa tu selección',body:card('Revisa tu selección','<p role="alert">'+esc(issue.message)+'</p>'+
              localLink(back,'Volver a mi selección','btn'))},issue.status);
          }
        }
        if(path==='/plans/service' || path==='/plans/service/stop'){
          requireOwner(actor);
          if(method==='GET'&&path==='/plans/service'){
            const quote=serviceQuote(db,actor,company,Object.fromEntries(target.searchParams));
            return render({title:'Revisa tu selección',omitCourtesy:true,walletStatusBelow:true,body:serviceReview(actor,company,quote)});
          }
          if(method==='POST'){
            if(path==='/plans/service/stop'){
              stopService(db,actor,company,data);
              return redirect(res,'/plans?view=agreements#rate-'+data.id);
            }
            const id=acceptService(db,actor,company,data);
            return redirect(res,'/requests/'+id);
          }
        }
        if(method==='GET'&&path==='/plans/new') {requireAgency(actor);requireThat(!actor.readOnlyCompany,'Publica las ofertas desde el catálogo de Lúmina.',403);return render({title:'Crear oferta',body:offerEditor(actor,url)});}
        if (method==='GET' && path==='/plans') {
          const view=target.searchParams.get('view')||'catalog';
          requireThat(['catalog','agreements','orders'].includes(view),'Vista no encontrada.',404);
          const pageIndex=integer(target.searchParams.get('page')||'0','página',{min:0,max:100000});
          let plans=view==='catalog'&&!directPrices?listPlans(db,actor.kind==='AGENCY',company?.id,{previewWallet:true}):[];
          const contracts=view==='agreements'&&company?contractsFor(db,company.id):[];
          let pauses;
          if(!directPrices&&view==='catalog'&&actor.kind==='OWNER'){
            const observed=walletRead?.account?.branchCount;
            let branches=company.loyalty_tenant?(Number.isSafeInteger(observed)&&observed>0?observed:null):1;
            let native=null,unavailable=false;
            if(!inTrial(db,company?.id) && company.loyalty_tenant && plans.some(p=>p.wallet!=='NONE'))try {
              const status=await wallets.subscription(actor);
              if(Array.isArray(status.branches)&&status.branches.length)branches=status.branches.length;
              if(nativeConsent(status.agreement) || status.legacy&&status.recurring&&status.startsOn>=paidFrom)native={membership:{coveredUntil:status.coveredUntil,nextChargeOn:status.nextChargeOn,
                plan:{recurring:status.recurring,walletEndsOn:status.endsOn,intervalMonths:status.intervalMonths||(status.cycle==='ANNUAL'?12:1)}}};
            } catch(issue) {
              if(!(issue instanceof Problem) || ![404,503].includes(issue.status))throw issue;
              unavailable=true;
            }
            pauses=servicePauses(db,company.id);
            plans=withEligibility(db,company.id,plans,native?.membership??walletRead?.account?.membership,{pauses}).map(p=>standardFor(p)?{...p,registeredBranches:branches}:p);
            if(unavailable)plans=plans.map(p=>p.wallet==='NONE'||p.pauseArea?p:{...p,blockedNow:'No se pudo consultar tu Wallet. Vuelve a intentarlo.',blockedNext:'No se pudo consultar tu Wallet. Vuelve a intentarlo.'});
          }
          const orders=view==='orders'?ordersFor(db,actor,company,pageIndex,target.searchParams.get('history')==='trial'):null;
          return render({title:'Paquetes y servicios',description:'Compara planes mensuales, anuales y trabajos de pago único.',
            omitCourtesy:true,walletStatusBelow:true,body:packagesPage({actor,company,url,directPrices,pauses:directPrices?servicePauses(db,company.id):pauses,history:view==='orders'?[]:serviceHistory(db,company),assistant:actor.kind==='OWNER'?assistantPlan(db,company.id):null,selection:Object.fromEntries(target.searchParams),free:inTrial(db,company?.id),plans,contracts:view==='agreements'&&company?await pricedContracts(db,wallets,actor,company,contracts,walletRead?.account):contracts,orders,view})});
        }
        if(method==='POST'&&path==='/plans/request') {
          try{
            let walletNotBefore=null;
            if(!inTrial(db,company?.id) && actor.kind==='OWNER' && company.loyalty_tenant) {
              const selected=Object.entries(data).filter(([key,value])=>key.startsWith('qty_')&&Number(value)>0)
                .map(([key])=>getPlan(db,key.slice(4))).filter(p=>p.items.some(i=>i.service==='WALLET') || p.wallet!=='NONE');
              if(selected.length && !db.get('SELECT id FROM package_orders WHERE company_id=? AND submission_key=?',company.id,data.key||'')){
                const membership=(await wallets.account(actor)).membership;
                for(const line of selected){
                  const check=legacySelection(membership,line);
                  const message=data.start_when==='NEXT_MONTH'?check.next:check.now;
                  requireThat(!message,message,409);
                  walletNotBefore=check.until||null;
                }
                actor=getSession(db,cookie);
                requireThat(actor && equal(actor.csrf,data._csrf),'Tu sesión cambió. Vuelve a entrar.',403);
                requireOperating(db,company.id);
              }
            }
            const id=submitOrder(db,actor,company,data,walletNotBefore);
            return redirect(res,url('/plans/orders/'+id));
          }catch(issue){
            if(!(issue instanceof Problem)||actor?.kind!=='OWNER'||data.renewal)throw issue;
            if(data.source==='wallet' && [400,409,502,503].includes(issue.status)){
              const context=inTrial(db,company?.id)?null:await walletPlanContext(db,wallets,actor,company);
              return showWalletPlans(context,issue.message,issue.status);
            }
            if(![400,409].includes(issue.status))throw issue;
            const pauses=servicePauses(db,company.id);
            return render({title:'Revisa tu selección',body:packagesPage({actor,company,url,pauses,history:serviceHistory(db,company),assistant:assistantPlan(db,company.id),free:inTrial(db,company?.id),plans:withEligibility(db,company.id,listPlans(db,false,company?.id,{previewWallet:true}),null,{pauses}),contracts:contractsFor(db,company.id),orders:{rows:[],page:0,more:false},view:'catalog',values:data,error:issue.message})},issue.status);
          }
        }
        const orderMatch=path.match(/^\/plans\/orders\/([^/]+)(?:\/(quote|accept|activate|cancel))?$/);
        if(orderMatch&&isId(orderMatch[1])) {
          const [,id,action]=orderMatch;
          const order=getOrder(db,actor,company,id);
          const currentBranches=async candidate=>candidate.lines.some(l=>standardIds.includes(l.plan_id))&&['REQUESTED','QUOTED'].includes(candidate.status)&&company.loyalty_tenant?
            confirmedBranchCount(actor.kind==='AGENCY'?await wallets.administration(actor,company.id,'account'):await wallets.account(actor)):candidate.initial_branches||1;
          const reviewPage=async(candidate,options={})=>{
            const reviewed=walletCheckout(db,candidate,await currentBranches(candidate))||candidate;
            let comparison='';
            if(actor.kind==='OWNER'&&!reviewed.trial_archive&&['REQUESTED','QUOTED','ACCEPTED'].includes(reviewed.status)){
              const outlook=await accountOutlook(db,wallets,actor,company);
              comparison=planComparisonPanel(planComparison(db,company,reviewed,outlook));
            }
            return orderPage({actor,company,url,order:reviewed,comparison,...options,
              audit:db.all("SELECT * FROM audit WHERE company_id=? AND subject='ORDER' AND subject_id=? ORDER BY seq DESC LIMIT 100",company.id,id)});
          };
          if(method==='GET'&&!action){
            let walletAvailable=false,walletScheduled=false;
            if(actor.kind==='OWNER' && order.status==='ACTIVE' && includesWallet(order)){
              const seed=db.all(`SELECT c.id,c.schedule_id,c.order_line_id FROM contracts c
                JOIN package_order_lines l ON l.id=c.order_line_id WHERE c.company_id=? AND l.order_id=? AND c.cancelled_at IS NULL`,company.id,order.id);
              if(seed.length){
                const context=await walletPlanContext(db,wallets,actor,company);
                const belongsToOrder=contract=>seed.some(initial=>initial.id===contract.id || initial.schedule_id && initial.schedule_id===contract.schedule_id);
                walletScheduled=context.booked.some(belongsToOrder);
                walletAvailable=!actor.businessBlocked && context.active && !context.error && !context.pending && context.contracts.some(belongsToOrder);
              }
            }
            return render({title:order.lines.length===1&&includesWallet(order)?'Mi plan de Wallet':'Tu combinación de servicios',
            body:(caseFolder(db,actor,company.id,'order',order.id)==='removed'?'':localLink(url(casePath('order',order.id)),'Conversación de la solicitud','btn secondary'))+await reviewPage(order,{walletAvailable,walletScheduled})});
          }
          if(method==='POST'&&action) {
            try {
              await commercialTurn(company.id,async()=>{
                actor=getSession(db,cookie);requireThat(actor&&equal(actor.csrf,data._csrf),'Tu sesión cambió. Recarga para continuar.',403);
                requireOperating(db,company.id);
                const latest=getOrder(db,actor,company,id);
                if(action==='accept'&&(includesWallet(latest)||walletCheckout(db,latest))) {
                  let branches=await currentBranches(latest);
                  const reviewed=validateWalletCheckout(db,actor,company,id,data,branches);
                  if(latest.status!=='ACTIVE'&&includesWallet(latest)) {
                    const account=await wallets.prepareActivation(actor);
                    if(latest.lines.some(line=>standardIds.includes(line.plan_id)))branches=confirmedBranchCount(account);
                    const raw=account.membership?.plan;
                    if(latest.after_trial)requireThat(!nativeConsent(raw?.walletAgreement),'Tu negocio ya tuvo un plan de Wallet. Revisa el acuerdo vigente antes de continuar.',409);
                    const previous=raw && (raw.walletAgreement?nativeConsent(raw.walletAgreement):(raw.startedOn||paidFrom)>=paidFrom)?raw:null;
                    const coveredUntil=previous?.walletEndsOn || account.membership?.coveredUntil || account.membership?.nextChargeOn;
                    const duplicate=reviewed.lines.some(l=>legacySelection(account.membership,l).next);
                    requireThat(!duplicate,'Tu suscripción Wallet ya incluye esta modalidad.',409);
                    const replacement=latest.start_when==='NEXT_MONTH' && reviewed.lines.filter(l=>l.items.some(i=>i.service==='WALLET')).every(l=>!coveredUntil || l.starts_on>=coveredUntil);
                    requireThat(!previous||replacement||!previous.recurring&&previous.walletEndsOn&&previous.walletEndsOn<=localDay(),'Ya existe un acuerdo anterior de Wallet. Revísalo antes de contratar otro para evitar cargos duplicados.',409);
                  }
                  actor=getSession(db,cookie);requireThat(actor&&equal(actor.csrf,data._csrf),'Tu sesión cambió. Recarga para continuar.',403);
                  confirmWalletCheckout(db,actor,company,id,data,branches);
                  advanceCalendar(db);
                  await syncCalendars(db,wallets.controlRemote);
                  return;
                }
                if(company.loyalty_tenant&&['accept','activate'].includes(action)&&latest.lines.some(line=>line.wallet!=='NONE'||line.items?.some(item=>item.service==='WALLET'))) {
                  const account=actor.kind==='AGENCY'?await wallets.administration(actor,company.id,'account'):await wallets.account(actor);
                  const plan=account.membership?.plan;
                  requireThat(!plan?.recurring&&(!plan?.walletEndsOn||latest.lines.every(line=>line.starts_on>=plan.walletEndsOn)),'Wallet ya tiene una suscripción. Desactiva su renovación y programa el paquete después del período vigente para evitar cargos duplicados.',409);
                  requireOperating(db,company.id);
                }
                ({quote:offerOrder,accept:acceptOrder,activate:activateOrder,cancel:cancelOrder})[action](db,actor,company,id,data);
                if(action==='activate')advanceCalendar(db);
              });
              if(actor.kind==='OWNER'&&includesWallet(order)){
                if(action==='cancel'&&data.source==='wallet')return redirect(res,'/plans/wallet');
                if(action==='accept'){
                  const pendingSync=db.get('SELECT 1 FROM wallet_calendar_sync WHERE company_id=? AND sent<revision',company.id);
                  if(pendingSync)return redirect(res,'/plans/wallet');
                  if(data.source!=='wallet')return redirect(res,order.start_when==='NEXT_MONTH'?'/plans/wallet':'/wallet');
                }
              }
              return redirect(res,url('/plans/orders/'+id));
            } catch(issue) {
              if (!(issue instanceof Problem) || ![400,409,503].includes(issue.status)) throw issue;
              if(action==='accept'&&actor?.kind==='OWNER'&&includesWallet(order)){
                // A first activation may have linked an existing Wallet with multiple branches.
                // Recover the durable link before calculating the new total and consent hash.
                const current=getSession(db,cookie);
                requireThat(current?.kind==='OWNER'&&current.id===actor.id&&current.revision===actor.revision&&
                  current.company_id===company.id&&equal(current.csrf,data._csrf),'Tu sesión cambió. Vuelve a ingresar.',403);
                requireOperating(db,company.id);
                actor=current;
                company=companyFor(db,actor);
              }
              const refreshed=getOrder(db,actor,company,id);
              return render({title:refreshed.lines.length===1&&includesWallet(refreshed)?'Mi plan de Wallet':'Revisa tu propuesta',body:await reviewPage(refreshed,{values:action==='quote'?data:{revision:data.revision},error:issue.message})},issue.status);
            }
          }
        }
        if (method==='POST') {
          requireAgency(actor);
          if (path==='/plans') {try{createPlan(db,actor,data);}catch(issue){if(!(issue instanceof Problem)||![400,409].includes(issue.status)||data.catalog_version!=='SIMPLE')throw issue;return render({title:'Revisa la oferta',body:offerEditor(actor,url,data,issue.message)},issue.status);}}
          else if (path==='/plans/withdraw') hidePlan(db,actor,data.plan);
          else if (path==='/plans/activate') throw new Problem('La contratación se activa desde una propuesta aceptada por el dueño en Paquetes y servicios.',410);
          else if (path==='/plans/cancel') cancelContract(db,actor,company,data.contract,data.reason);
          else throw new Problem('Acción no encontrada.',404);
          return redirect(res,url('/plans'));
        }
      }
      if (path==='/reports' && method==='GET') {
        requireThat(socialChannels.some(key=>can(actor,key)),'Tu acceso no incluye métricas de redes.',403);
        const report = analytics(db,actor,company.id,{from:target.searchParams.get('from'),to:target.searchParams.get('to')});
        return render({title:'Métricas',description:'Seguimiento por canal y cobertura de las mediciones.',layout:'content',contentView:'metrics',body:metricsPage(actor,url,report)});
      }
      if (path.startsWith('/maps')) {
        requireAccess(actor,'MAPS');
        if (path==='/maps' && method==='GET') return render({title:'Google Maps',
          description:'Reseñas, borradores de respuesta y mediciones por ubicación.',
          body:mapsPage(actor,url,mapsData(db,actor,company.id))});
        if (method==='POST') {
          const action = {'/maps/location':addLocation,'/maps/measurement':addMapsMetric,'/maps/review':addReview}[path];
          requireThat(action,'Acción no encontrada.',404);
          action(db,actor,company,data);
          return redirect(res,url('/maps'));
        }
      }
      throw new Problem('La página solicitada no existe.',404);
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      securityHeaders(res);
      const expected = error instanceof Problem;
      const status = expected ? error.status : 500;
      if (!expected) process.stderr.write('Lúmina: fallo interno de solicitud.\n');
      const message = expected ? error.message : 'No se pudo completar la operación. Vuelve a intentarlo.';
      if (api) return json(res,status,{code:error.code || 'LUMINA_ACCESS',message:error.counterMessage || message});
      const back = actor ? (actor.kind==='AGENCY' ? '/dashboard' : '/home') : '/login';
      const title=status===404?'Página no disponible':status===403?'Acceso restringido':'Revisa la operación';
      return render({title,body:`<section class="card access-error"><p role="alert">${esc(message)}</p><div class="actions">${localLink(back,actor?'Volver a mi espacio':'Ingresar a Lúmina','btn')}${actor?localLink('/help','Ver ayuda','btn secondary'):''}</div></section>`},status);
    }
  });
  let retryRunning=false;
  const retry=()=>{if(retryRunning)return;retryRunning=true;Promise.resolve().then(()=>advanceCalendar(db)).then(()=>syncCalendars(db,wallets.controlRemote)).then(()=>syncServiceRates(db,wallets)).finally(()=>controls.sweep()).catch(()=>{}).finally(()=>{retryRunning=false;});};
  const timer=setInterval(retry,30000);timer.unref();server.once('listening',retry);server.once('close',()=>clearInterval(timer));
  if(publicOrigin?.startsWith('https://')&&integration.platformToken){
    const alertsTimer=setInterval(()=>notices.sweep().catch(()=>{
      process.stderr.write('Lúmina · Se reintentarán los avisos.\n');
    }),30000);
    alertsTimer.unref();
    server.once('close',()=>{clearInterval(alertsTimer);notices.stop();});
  }
  if (assistant.metaReady) {
    const sweep=setInterval(inbox.wake,5000);
    sweep.unref();
    server.once('listening',inbox.wake);
    server.once('close',()=>{clearInterval(sweep);inbox.stop();});
  }
  const agendaTimer=setInterval(google.wake,15000);
  agendaTimer.unref();
  server.once('listening',google.wake);
  server.once('close',()=>{clearInterval(agendaTimer);google.stop();});
  server.stopAssistant=()=>Promise.all([inbox.stop(),google.stop()]);
  return server;
}
