"use server";

import { isOneOf, errorMessage } from "@/lib/guards-core";
import crypto from "node:crypto";
import { withParam, localPath } from "@/lib/local-url-core";
import fs from "node:fs";
import path from "node:path";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { all, get, run, tx, q, setSetting, getSetting, UPLOAD_DIR } from "@/lib/db";
import { openPoamByPrefix } from "@/lib/poam-match";
import { personFromForm, WHO } from "@/lib/people";
import {
  audit, assertRole, hasRole, canView, createSession, userForCert, loginBanner, dismissSessionNotice, destroySession, hashPassword, passwordProblem, requireAdmin, requireUser, type User,
  confirmCurrentPassword, endOtherSessions, requireAssessor, requireSignedIn, signedInUser,
} from "@/lib/auth";
import { EDITOR_ROLES, WORKFLOWS, TASKS, TASK_STATUSES, IMPACT, DECISIONS, riskLevel, type RoleId, SYSTEM_ROLES, SYSTEM_TYPES, LIFECYCLES, POAM_STATUSES, SEVERITIES, IMPL_STATUSES, CONTROL_TYPES, ASSESS_RESULTS, ASSESSMENT_KINDS, ASSESSMENT_STATUSES, roleName } from "@/lib/rmf";
import { applyBaseline, applyOverlay, getSystem, recomputeCategorization, setTask, taskStatuses, activeWorkflow, stageRole, roleHeldByOthers, ensureReady, systemControls } from "@/lib/systems";
import { loadCatalog, CATALOG_FILES } from "@/lib/catalog";
import { outboundFetch, NIST_OSCAL_BASE } from "@/lib/network";
import { parseAuditSnapshot, evaluateSnapshot, controlEvidence } from "@/lib/audit-status";
import { auditEvidence } from "@/lib/audit-status";
import { installZtDataset, resetZtDataset, ztData, ztReadiness, toOscalId } from "@/lib/zt";
import { parseControlId, withRev, bareId, type Rev } from "@/lib/rev";
import { catOf, stigControlResults, stigSummary, installCciList } from "@/lib/stig";
import { vulnsByPlugin, scanHosts, currentVulns, scanResults, scanSummary, SCAN_MAX_AGE_DAYS, SEVERITY_NAME, PLUGIN_RE, SCAN_POAM_SOURCE } from "@/lib/scan";
import { ppsmPicture, ppsmResults, ppsFromRows, parsePorts, portText, hasPorts, normProtocol, DIRECTIONS, STATUSES as PPS_STATUSES, CAL, type PpsDraft, type PpsEntry } from "@/lib/ppsm";
import { inventoryPicture, inventoryResults, inventoryFromRows, eolLookup, isoDate, KINDS as INV_KINDS, EOL_REF_AS_OF, type Component, type ComponentDraft } from "@/lib/inventory";
import { privacyRecord, privacyPicture, privacyResults, determination, addYears, PIA_REVIEW_YEARS, YN as PRIV_YN, RECORD_COUNTS, PAS, IMPACTS, SUBJECTS, PII_CATEGORIES, SOURCES as PRIV_SOURCES, METHODS, SHARING } from "@/lib/privacy";
import { saveAppointment, removeAppointment, setAppointmentRoles } from "@/lib/appointments";
import { odpFromRows } from "@/lib/ssp171-core";
import { catalogParams, saveOrgParams, fillSystemParams, paramsFromRows } from "@/lib/params";
import { fillFrParams, saveFrResponse, checkFr26Release } from "@/lib/fedramp26";
import { applyFrequencyPlan } from "@/lib/agency-frequency";
import { assessmentScope } from "@/lib/assess-schedule";
import { remediationTimelines, saveRemediationTimelines } from "@/lib/remediation";
import { timelinesFromForm, poamDays, catDays, timelineDue } from "@/lib/remediation-core";
import { acceptanceExpiryProblem } from "@/lib/poam-accept-core";
import { openFrVuln, openAllFrVulns, saveFrVuln, linkFrVulnPoam, raiseFrVulnPoam } from "@/lib/fedramp-ver";
import { saveItem } from "@/lib/accred";
import { saveMarketplace, clearMarketplace, parseMarketplace, MKT_URL } from "@/lib/fedramp-mkt";
import { createOcr, saveOcr, markOcrSent } from "@/lib/fedramp-ocr";
import { saveCpo } from "@/lib/fedramp-cpo";
import { sanitizationFromRows, unloggedSanitization } from "@/lib/sanitize-core";
import { recordDirectiveReport, assignableSystems, importDirectives, directivesNowMatching } from "@/lib/directives";
import { isPassedOnFile, importPassedOnFile } from "@/lib/passed-on";
import { saveDirective, closeDirective, deleteDirective, assignSystems, unassignSystem, saveResponse, saveResponses, responsePoam } from "@/lib/directives";
import { saveIaProduct, removeIaProduct, importIaProducts } from "@/lib/niap";
import { KINDS as MAINT_KINDS, MODES as MAINT_MODES, DIAG_MEDIA as MAINT_DIAG, OFFSITE_MEDIA as MAINT_OFFSITE, maintFromRows, unloggedMaintenance, type MaintDraft } from "@/lib/maint-core";
import { MEDIA_TYPES as SAN_MEDIA, METHODS as SAN_METHODS, TECHNIQUES as SAN_TECHNIQUES, VERIFICATIONS as SAN_VERIFICATIONS, DESTINATIONS as SAN_DESTINATIONS, CLASSIFICATIONS as SAN_CLASSIFICATIONS, type SanitizationDraft } from "@/lib/sanitize-core";
import { cryptoPicture, cryptoWeakness, importCrypto, USES as CRYPTO_USES, VALIDATIONS as CRYPTO_VALIDATIONS, CERT_STATUSES as CRYPTO_CERT_STATUSES, STATUSES as CRYPTO_STATUSES, QUANTUM as CRYPTO_QUANTUM, type CryptoDraft } from "@/lib/crypto";
import { CDS_BASELINE, interconnectPicture, needsAction as icNeedsAction, addDays as icAddDays, REVIEW_DAYS as IC_REVIEW_DAYS, AGREEMENTS as IC_AGREEMENTS, STATUSES as IC_STATUSES, DIRECTIONS as IC_DIRECTIONS, METHODS as IC_METHODS, PARTNER_ATO as IC_PARTNER_ATO, IMPACTS as IC_IMPACTS, CLASSIFICATIONS as IC_CLASSIFICATIONS, type IcDraft } from "@/lib/interconnect";
import { runReminders, sendTestEmail as sendReminderTest, FREQUENCIES as REMINDER_FREQUENCIES } from "@/lib/reminders";
import { validAddress } from "@/lib/smtp";
import { parseGroupMap } from "@/lib/group-map-core";
import { testIdp as testOidcIdp, allowedUrl as oidcAllowedUrl, isLoopback as oidcIsLoopback, MATCH_FIELDS as OIDC_MATCH_FIELDS } from "@/lib/oidc";
import { readEmassExport, storedImport as storedEmassImport, applyFileImport as applyEmassFileImport } from "@/lib/emass-file";
import { checkAiUrl, checkModel, testAi } from "@/lib/ai-draft";
import { passwordSignIn, testLdap, syncLinkedAccounts, checkLdapUrl, checkAttr, checkDn } from "@/lib/ldap";
import { testEmassConnection, emassSystems, pushPoams as pushPoamsToEmass, pushTests as pushTestsToEmass, fetchApMap as fetchEmassApMap, saveApPairs as saveEmassApPairs, apMapFromRows as emassApMapFromRows, saveSlcm as saveEmassSlcm, pushControls as pushControlsToEmass, importProfile as importEmassProfile, importControls as importEmassControls, importPoams as importEmassPoams, pushBaseline as pushBaselineToEmass, importBaseline as importEmassBaseline, SLCM_FREQUENCIES, SLCM_METHODS } from "@/lib/emass-api";
import { suggestedTemplates as suggestedReviewTemplates, addMonths as addReviewMonths, OUTCOMES as REVIEW_OUTCOMES } from "@/lib/reviews";
import { readTable, hasColumns } from "@/lib/table-core";
import { readSspUpload as readOscalSspUpload, storedSsp as storedOscalSsp, applySsp as applyOscalSspImport } from "@/lib/oscal-import";
import { assertPoamEditable, setPoamRecordOwner } from "@/lib/poam-owner";
import { stigPoamsFor } from "@/lib/stig-poams";
import { generatePoamsFromAssessment } from "@/lib/assessment-poams";
import { readMappedUpload, storedMapped, saveMapping as saveGrcColumnMapping, asPoamImport, asArImport, asSspImport, kindOf as grcKindOf, pageFor as grcPageFor } from "@/lib/grc-mapped";
import { savePull as saveGrcPullSettings, pullNow as runGrcPullNow, deletePull as deleteGrcPullSettings } from "@/lib/grc-pull";
import { readResultsUpload, storedPoam as storedOscalPoam, storedAr as storedOscalAr, applyPoam as applyOscalPoamPlan, applyAr as applyOscalArPlan, assertImporter as assertOscalImporter } from "@/lib/oscal-results-import";
import { noticesFromRows as iavmNoticesFromRows, saveNotices as saveIavmNotices } from "@/lib/iavm";
import { runBackup as runBackupNow } from "@/lib/backup";
import { dailyMaintenance as integDailyMaintenance, pruneHistory as integPruneHistory, assertCanImport as integAssertCanImport, recomputeSystem as integRecomputeSystem, separateAsset as integSeparate, connector as integConnector, startRun as integStartRun, finishRun as integFinishRun, ingest as integIngest, decide as integDecide, mergeAssets as integMerge, setAsset as integSetAsset, analystConnector as integAnalystConnector, type Connector as IntegConnector } from "@/lib/integ";
import { impl as integImpl, importFiles as integImportFiles, syncApi as integSyncApi, syncInternal as integSyncInternal, syncSpool as integSyncSpool, syncWatched as integSyncWatched, checkWatchDir as integCheckWatchDir, testApi as integTestApi } from "@/lib/integ-connectors";
import { fromAnalyst as integFromAnalyst } from "@/lib/integ-parsers-core";
import { assertMarking, assertEntryMarking, screenRecords, screenFormFiles, screenFiles, saveHandling } from "@/lib/handling";
import { teamsNotice, saveTarget, deleteTarget, testTarget, pushPoam, pushChange, refreshLinks, unlink, spDownload, linkImported, spUpload } from "@/lib/collab";
import { startSweep, redactSweep } from "@/lib/spill";
import { integControlResults, rollupSeverity as integRollupSeverity } from "@/lib/integ-controls";
import { escalateNew as integEscalateNew, escalateAttach as integEscalateAttach, draftFor as integDraftFor } from "@/lib/integ-incident";
import { raisePoams as integRaisePoams, completeVerified as integCompleteVerified, raisable as integRaisable } from "@/lib/integ-poam";
import { assignable, checkOwner, checkAssessor, reassignOwned, setPoamOwner, setControlOwner } from "@/lib/assign";
import { saveScope as saveCmmcScope, saveEsps as saveCmmcEsps } from "@/lib/cmmc-scope";
import { saveReciprocity } from "@/lib/reciprocity";
import { addCondition as addAtoCondition, updateCondition as updateAtoCondition, conditionsFromDecision } from "@/lib/ato-conditions";
import { saveContract, deleteContract, linkSystem as linkContractSystem, unlinkSystem as unlinkContractSystem, saveSub as saveContractSub, deleteSub as deleteContractSub } from "@/lib/contracts";
import { saveSsp as saveSsp171, draftRev3 as draftSsp171Rev3, draftRev3FromRev2 as draftSsp171FromRev2, publishSsp as publishSsp171, isSspRev, fillOdpsFromOrg, saveOrgOdps, allOdps } from "@/lib/ssp171";
import { fwAssessment, createFwAssessment, updateFwMeta, saveResult as saveFwResult, saveQuick as saveFwQuick, completeFwAssessment, setStatusDate as setFwStatusDate, closeoutFwAssessment, recordAffirmation as recordFwAffirmation, reopenFwAssessment, deleteFwAssessment, raiseFwPoams, saveFwDefaults, requireOnSystems as requireFwOnSystems, completeFwPoams, importResults as importFwResults, confirmCarried as confirmFwCarried, saveEvidence as saveFwEvidence, resultsOwned as fwResultsOwned, deletionBlocked as fwDeletionBlocked, setRequired as setRequiredFramework, removeRequired as removeRequiredFramework, type FwAssessment } from "@/lib/frameworks";
import { addAssessor, removeAssessor, assignedAssessment, takesAssessor } from "@/lib/c3pao";
import { saveMilestones as saveCapMilestones } from "@/lib/cap";
import { saveSnapshot as saveMetricsSnapshot, deleteSnapshot as deleteMetricsSnapshot } from "@/lib/metrics";
import { CATEGORIES as ARTIFACT_CATEGORIES } from "@/lib/artifact-core";
import { reviewDateFor as artifactReviewDate, updateArtifact, reviewArtifact, supersede as supersedeArtifact, artifactById } from "@/lib/artifacts";
import { createToken, revokeToken, saveApiSettings, apiSettings } from "@/lib/api";
import { cookies } from "next/headers";
import { named, personNamed } from "@/lib/name-match-core";
import { isLocalPath } from "@/lib/action-dest-core";
import { createAccountRequest, accountRequestStatus, decideAccountRequest, setAccountRequests } from "@/lib/account-requests";
import { importScanUploads, importStigUploads, startTask } from "@/lib/uploads";
import { readiness as packageReadiness, readinessGateOn, setReadinessGate } from "@/lib/readiness";
import { importRoster } from "@/lib/roster";
import { importWorkbook as importAssessmentWb } from "@/lib/assess-workbook";
import { parseKev, saveKev, clearKev, KEV_URL } from "@/lib/kev";
import { createAccessRequest, decideAccessRequest, withdrawAccessRequest, acknowledgeRob, saveRob, robGateOn, robStatus } from "@/lib/access";
import { generatePlan, savePlan, rebaseline, addMilestone, deleteMilestone } from "@/lib/schedule";
import { saveDoc as savePolicyDoc, recordReview as recordPolicyReview, deleteDoc as deletePolicyDoc } from "@/lib/policies";
import { agencyProblem } from "@/lib/agencies-core";
import { parseKinds as parseCalendarKinds } from "@/lib/calendar-core";
import { bulkUpdate, bulkMessage, providerProblem, type BulkChange } from "@/lib/control-bulk";
import { copyStatements, copyMessage, parseSource, sameText, orgStatement, saveOrgStatement } from "@/lib/statement-copy";
import { saveRegistration, initialRegistration, EMPTY as EMPTY_REGISTRATION, inputProblem as registrationProblem, type Registration } from "@/lib/registration";
import { addComment, deleteComment, resolveThread, readMention, readAllMentions, linkFor as commentLink, isEntity as isCommentEntity } from "@/lib/comments";
import { createRequest as createEvidenceRequest, respondRequest as respondEvidenceRequest, reviewRequest as reviewEvidenceRequest, cancelRequest as cancelEvidenceRequest, requestById as evidenceRequestById, requestFiles as evidenceFiles, respondCheck as respondEvidenceCheck } from "@/lib/evidence";
import { unitRefs, createUnit as createOrgUnit, updateUnit as updateOrgUnit, deleteUnit as deleteOrgUnit, grantUnitRole, revokeUnitRole, setSystemUnit } from "@/lib/orgs";
import { createChange, analyzeChange, decideChange, implementChange, verifyChange, saveScn, markScnSent } from "@/lib/changes";
import type { Scn, ScnNotice } from "@/lib/fedramp-scn-core";
import { readCrmUpload, storedCrm, applyCrm, saveProvider as saveCrmProvider, PROVIDER_PREFIX as CRM_PROVIDER_PREFIX, TABLE_EXT_CRM } from "@/lib/crm";
import { saveRisk, acceptRisk, reviewRisk, deleteRiskRow, riskPoam, riskById } from "@/lib/risks";
import { importSbom, deleteSbom, vulnPoam, saveSupplier, deleteSupplier, SBOM_MAX } from "@/lib/scrm";
import { saveProfile as saveCpProfile, saveFunction as saveCpFunction, deleteFunction as deleteCpFunction, recordTest as recordCpTest, hours as cpHours, functions as cpFunctions } from "@/lib/contingency";
import { createPentest, updatePentest, setPentestStatus, addFinding as addPentestFinding, setFindingStatus as setPentestFindingStatus, poamFromFinding as poamFromPentestFinding, KINDS as PENTEST_KINDS, FINDING_SEVERITIES as PENTEST_SEVERITIES, type PentestInput } from "@/lib/pentest";
import { recordExercise as recordIrExerciseLib, EXERCISE_KINDS as IR_EXERCISE_KINDS, RESULTS as IR_RESULTS } from "@/lib/ir-exercise";
import { createIncident, updateIncident, setStage as setIncidentStage, recordReport as recordIncidentReport, addNote as addIncidentNote, poamFromIncident, formTime, saveIec, markIecSent, CATEGORIES as INCIDENT_CATEGORIES, type IncidentInput } from "@/lib/incidents";
import { listOf, type IecReport } from "@/lib/fedramp-iec-core";
import { submitReport as submitConmon, acknowledgeReport as acknowledgeConmon, MONTH_RE as CONMON_MONTH_RE } from "@/lib/conmon";
import { assertReviewSeparation, needsValidation, editNeedsValidation, downgradeNeedsApproval, DOWNGRADE_ROLES, requestClosure, decideClosure, withdrawClosure, CLOSURE_SCOPES } from "@/lib/sod";
import { BANNER_MODES as LOGIN_BANNER_MODES, BANNER_MAX as LOGIN_BANNER_MAX } from "@/lib/login-notice-core";
import { IDLE_MIN as SESSION_IDLE_MIN, IDLE_MAX as SESSION_IDLE_MAX, MAX_HOURS_MIN as SESSION_HOURS_MIN, MAX_HOURS_MAX as SESSION_HOURS_MAX } from "@/lib/session-core";
import { runInactivity, submitReview, INACTIVE_MIN_DAYS, INACTIVE_MAX_DAYS, REVIEW_MONTHS } from "@/lib/account-review";
import { runArchive, RETENTION_MIN_DAYS, RETENTION_MAX_DAYS } from "@/lib/audit-archive";
import { syslogConfig, forwardPending, sendTest as sendSyslogTest, hostProblem as syslogHostProblem, TRANSPORTS as SYSLOG_TRANSPORTS, FORMATS as SYSLOG_FORMATS, FACILITIES as SYSLOG_FACILITIES, DEFAULT_PORT as SYSLOG_PORTS } from "@/lib/syslog";
import { presentedCert, pkiConfig, transport, trustStore, importTrust, removeTrust, importCrl, refreshCrls } from "@/lib/pki";
import { ELIGIBILITY, INVESTIGATIONS, oneOf } from "@/lib/personnel-core";
import { notifyUsers } from "@/lib/notify";
import { importCrosswalk, deleteCrosswalk } from "@/lib/crosswalks";
import { importPersonnel } from "@/lib/personnel";
import { facility as facilityRow, parseFacilityRows, FACILITY_KINDS, APPROVED_LEVELS, FACILITY_STATUSES } from "@/lib/facility";
import { parseCertFile, chainChecks, recheckChainsNow, inventoryOcsp, parseCertRows, certificate, guessIssuerType, ISSUER_TYPES, CERT_USES, CERT_STATUSES as CERTIFICATE_STATUSES } from "@/lib/certs";

import { EVIDENCE_KINDS } from "@/lib/integ-core";
import { shownError, errorRef } from "@/lib/error-core";
import { staleProblem } from "@/lib/stale-core";
import { loadBundled as loadBundledProfile, importProfile, setProfileStatus, setProfileReviewed, deleteProfile, saveLibControl, addMapping, reviewMapping, deleteMapping, importControls as importLibControls, importMappings as importLibMappings, bulkReview as bulkReviewMappings } from "@/lib/profiles";
import { proposeSuggested, dismissSuggested, restoreDismissed, suggestionsFor } from "@/lib/map-suggest";
import { linkFinding, unlinkFinding } from "@/lib/lib-findings";
import { setApplicability } from "@/lib/applicability";
import { createAssessment as createProfileAssessment, saveResult as saveProfileResult, completeAssessment as completeProfileAssessment, reopenAssessment as reopenProfileAssessment, deleteAssessment as deleteProfileAssessment, assignRequirements as assignProfileRequirements, raiseProfilePoams, submitAssessment as submitProfileAssessment, returnAssessment as returnProfileAssessment, importResults as importProfileResults, useRequestEvidence as useProfileRequestEvidence, inheritResults as inheritProfileResults, createForSystems as createProfileForSystems, setResults as setProfileResults, requestEvidenceFor as requestProfileEvidence, setReviewRule as setProfileReviewRule } from "@/lib/profile-assess";
import { addEvidence as addLibEvidence, reviewEvidence as reviewLibEvidence, deleteEvidence as deleteLibEvidence } from "@/lib/lib-evidence";
import { setModules, moduleOn } from "@/lib/modules";
import { moduleById, type ModuleId } from "@/lib/modules-core";
import { importPostureReport, deletePostureReport, setPostureViewer, saveExpectedReporter, deleteExpectedReporter, setPostureTargets, importUpstreamTargets, clearUpstreamTargets, setPostureStatement, setPostureRemark, setReportingDuty, trustKey, trustReportKey, trustUpstreamKey, untrustKey, setRequireSigned } from "@/lib/posture-report";
import { savePostureSource, setPostureSourceEnabled, deletePostureSource, pullPostureSource, saveUpstreamSource, clearUpstreamSource, pullUpstreamTargets } from "@/lib/posture-pull";
import { importBundle as importStixBundle, saveFeed as saveTiFeed, setFeedEnabled as setTiFeedEnabled, deleteFeed as deleteTiFeed, resetFeedCursor as resetTiFeedCursor, checkFeed as checkTiFeed, pullFeed as pullTiFeed } from "@/lib/ti";
import { takeBaseline, recordBaselineNow } from "@/lib/ato-baseline";
import { saveTemplate, applyTemplate, updateTemplate, deleteTemplate } from "@/lib/system-templates";
import { saveModel, saveStages, setModelStatus, deleteModel, saveEntry, deleteEntry, entryToRisk } from "@/lib/threat-models";
import { DREAD } from "@/lib/threat-model-core";
import { beginSecondStep, beginAccountSetup, currentChallenge, endChallenge, verifyChallengeCode, disableOwn, regenerateCodes, showCodesOnce, clearMfa } from "@/lib/mfa";
import { MFA_POLICIES, MFA_POLICY_LABEL, type MfaPolicy } from "@/lib/totp-core";
import { importSspDocx, removeSspImport } from "@/lib/ssp-import";
import { saveCourse, deleteCourse, recordCompletion, deleteCompletion, importCompletions } from "@/lib/training";
import { recordReview as recordAuditReview, saveReviewEvery } from "@/lib/audit-review";
import { saveView, deleteView } from "@/lib/report";
/* ---------- helpers ---------- */

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
// A person chosen by typing (a PersonPicker past PICKER_SELECT_MAX accounts) arrives as `<k>__who`; it reads as that account's id.
const n = (fd: FormData, k: string) => (!fd.has(k) && fd.has(k + WHO) ? personFromForm(fd, k) : Number(fd.get(k)));
const opt = (fd: FormData, k: string) => s(fd, k) || null;
/** An optional date field: blank is null; anything else must read as a date, stored as YYYY-MM-DD. */
const optDate = (fd: FormData, k: string, label: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error(`${label}: enter a date.`); } };
/** A field limited to listed values, as the form's select offers them: blank gives the default, anything else is refused. */
function pickOne<T extends readonly string[]>(fd: FormData, k: string, list: T, label: string, dflt: T[number] | "" = ""): T[number] | "" {
  const raw = s(fd, k);
  if (!raw) return dflt;
  const v = list.find((x) => x === raw);
  if (!v) throw new Error(`${label}: choose one of the listed values.`);
  return v;
}
const todayIso = () => new Date().toISOString().slice(0, 10);
/** Refuse a save when the record changed after the form was opened (the form sends what it saw as seen_at). */
function assertFresh(fd: FormData, current: string | null | undefined, what: string) {
  const p = staleProblem(s(fd, "seen_at"), current, what);
  if (p) throw new Error(p);
}

function msg(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

/** Run a mutation and send the user back with a flash message. */
/**
 * A turned-off module's forms do nothing. Its pages are gone (requireModule in their layouts), but a form posted anyway
 * would still run its action, so each of the module's actions starts here.
 */
function moduleForm(id: ModuleId) {
  if (!moduleOn(id)) redirect(withParam("/inbox", "err", `${moduleById(id)?.name ?? "That module"} is turned off. An administrator can turn it on under Settings, Modules.`));
}

/**
 * Run a form action and redirect back with its message. `who` is the kind of account it serves: staff (the default), an
 * external assessor on the assessor pages, or either (password, rules of behavior).
 */
async function handle(fd: FormData, fn: (u: User) => Promise<string | void> | string | void, opts: { ungated?: boolean; who?: "staff" | "assessor" | "any" } = {}) {
  const back = s(fd, "_back") || "/";
  let dest: string;
  let who: User | null = null;
  try {
    const u = await (opts.who === "assessor" ? requireAssessor() : opts.who === "any" ? requireSignedIn() : requireUser());
    who = u;
    // With the rules-of-behavior gate on, nothing but the acknowledgement itself runs until the user acknowledges (PL-4).
    if (!opts.ungated && robGateOn() && !robStatus(u.id).current) throw new Error("Acknowledge the rules of behavior first.");
    // Every uploaded file passes the handling boundary and spillage screen before the action reads it (AC-4, IR-9).
    const sid = Number(fd.get("system_id"));
    await screenFormFiles(u, new URL(back, "http://x").pathname, Number.isInteger(sid) && sid > 0 && getSystem(sid) ? sid : null, fd.values());
    const r = await fn(u);
    dest = typeof r === "string" && isLocalPath(r) ? localPath(r) : withParam(back, "ok", typeof r === "string" ? r : "Saved.");
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
    const ref = errorRef(), shown = shownError(e, ref);
    if (shown.internal) {
      // The detail is for administrators (SI-11 b): the server log, and the audit log when we know who it was.
      console.error(`[${ref}] ${shown.detail}`, e instanceof Error ? e.stack : "");
      try { if (who) audit(who, "Action failed with an unexpected error", { details: { ref, error: shown.detail.slice(0, 500), back: back.slice(0, 200) } }); } catch { /* the audit write itself failed; the server log has it */ }
    }
    dest = withParam(back, "err", shown.text);
  }
  revalidatePath("/", "layout");
  redirect(dest);
}

function sysId(fd: FormData) {
  const id = n(fd, "system_id");
  if (!getSystem(id)) throw new Error("System not found.");
  return id;
}
const revFor = (id: number): Rev => getSystem(id)!.control_rev;
/** Parse a typed control ID for this system's 800-53 revision. */
const cidFor = (id: number, raw: string) => parseControlId(raw, revFor(id));
const editor = (u: User, id: number, what?: string) => assertRole(u, id, EDITOR_ROLES, what);

/* ---------- first run, login ---------- */

export async function setupAction(fd: FormData) {
  if (get("SELECT 1 AS x FROM users LIMIT 1")) redirect("/login");
  const username = s(fd, "username"), pw = s(fd, "password"), name = s(fd, "display_name") || username;
  const mode = s(fd, "network_mode") === "connected" ? "connected" : "airgapped";
  const problem = !/^[A-Za-z0-9._-]{3,64}$/.test(username) ? "Username must be 3–64 letters, digits, dot, dash or underscore." : passwordProblem(pw) ?? (pw !== s(fd, "confirm") ? "Passwords do not match." : null);
  if (problem) redirect("/setup?err=" + encodeURIComponent(problem));
  ensureReady();
  const r = run("INSERT INTO users(username, display_name, email, password_hash, is_admin) VALUES (?,?,?,?,1)", username, name, opt(fd, "email"), hashPassword(pw));
  setSetting("network_mode", mode);
  setSetting("org_name", s(fd, "org_name") || "Organization");
  const banner = s(fd, "classification_banner").slice(0, 120);
  if (banner) setSetting("classification_banner", banner);
  const notice = s(fd, "login_banner_mode") === "dod" ? "dod" : "generic";
  setSetting("login_banner_mode", notice);
  setSetting("account_requests", fd.get("account_requests") ? "1" : "0");
  const u = get<User>("SELECT * FROM users WHERE id = ?", Number(r.lastInsertRowid))!;
  audit(u, "Initial setup", { details: { network_mode: mode, sign_in_notice: notice, classification_banner: banner || undefined, account_requests: !!fd.get("account_requests") } });
  if (fd.get("modules_shown")) setModules(u, fd.getAll("module").filter((x): x is string => typeof x === "string"));
  await createSession(u.id, "password");
  redirect("/?welcome=1");
}

/* ---------- Account requests from the sign-in page (no session) ---------- */

const ACCT_COOKIE = "ramp_acct_req";
/** Keep a verified reference in a short-lived cookie, so the status page shows it without putting it in the address. */
async function rememberRequest(ref: string) {
  (await cookies()).set(ACCT_COOKIE, ref, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: 15 * 60, path: "/request-account" });
}

export async function accountRequestAction(fd: FormData) {
  let ref: string;
  try {
    ref = createAccountRequest({ username: s(fd, "username"), displayName: s(fd, "display_name"), email: s(fd, "email"), organization: s(fd, "organization"), supervisor: s(fd, "supervisor"),
      systemId: Number(s(fd, "system_id")) || null, role: s(fd, "role"), justification: s(fd, "justification"), robAck: !!fd.get("rob_ack") },
      String(fd.get("password") ?? ""), String(fd.get("confirm") ?? ""), s(fd, "rob_version"));
  } catch (e) {
    redirect("/request-account?err=" + encodeURIComponent(errorMessage(e)));
  }
  await rememberRequest(ref);
  redirect("/request-account/status?sent=1");
}

export async function accountStatusAction(fd: FormData) {
  const ref = s(fd, "ref").toUpperCase();
  const found = !!accountRequestStatus(ref, s(fd, "username"));
  audit(null, found ? "Checked an account request's status" : "Account request status check did not match", { details: { ref: ref.slice(0, 20) } });
  if (!found) redirect("/request-account/status?err=" + encodeURIComponent("No request matches that reference code and username."));
  await rememberRequest(ref);
  redirect("/request-account/status");
}

export async function accountRequestDecision(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    if (s(fd, "op") === "toggle") { setAccountRequests(a, !!fd.get("on")); return "Saved."; }
    const approve = s(fd, "op") === "approve";
    decideAccountRequest(a, n(fd, "request_id"), approve, s(fd, "note"));
    return approve ? "Account created. It can sign in now; roles on systems are requested from Request access." : "Request denied; the requester sees your reason.";
  });
}

export async function loginAction(fd: FormData) {
  // The directory checks the password for accounts linked to it, when directory sign-in is on; the app checks the rest.
  const r = await passwordSignIn(s(fd, "username"), String(fd.get("password") ?? ""));
  if (!r.user) {
    audit(null, "Login failed", { details: { username: s(fd, "username").slice(0, 64) } });
    redirect("/login?err=" + encodeURIComponent(r.error!));
  }
  const via = r.via === "ldap" ? "directory" : "password";
  // With two-factor on (or required), the password only opens the second step; the session comes after the code.
  if (await beginSecondStep(r.user, via)) {
    audit(r.user, "Password accepted; two-factor code needed", { details: { via } });
    redirect("/login/verify");
  }
  await createSession(r.user.id, via);
  audit(r.user, r.via === "ldap" ? "Login (directory)" : "Login", { details: { banner: loginBanner().id } });
  redirect("/");
}

/* ---------- two-factor sign-in (IA-2(1), IA-2(2), IA-2(8)) ---------- */

const ENDED = "That sign-in step has ended. Sign in again.";

async function finishSignIn(user: User, via: "password" | "directory", second: string) {
  await createSession(user.id, via === "directory" ? "directory + authenticator code" : "password + authenticator code");
  audit(user, via === "directory" ? "Login (directory)" : "Login", { details: { banner: loginBanner().id, second_factor: second } });
  redirect("/");
}

/** The code typed on the sign-in step: completes the sign-in, or (setting up) turns two-factor on and shows recovery codes. */
export async function mfaVerifyAction(fd: FormData) {
  const ch = await currentChallenge();
  if (!ch || (ch.kind !== "sign-in" && ch.kind !== "setup")) redirect("/login?err=" + encodeURIComponent(ENDED));
  const r = await verifyChallengeCode(ch, s(fd, "code"));
  if (!r.ok) redirect((await currentChallenge()) ? "/login/verify?err=" + encodeURIComponent(r.error) : "/login?err=" + encodeURIComponent(r.error));
  if (r.done) { await endChallenge(); await finishSignIn(ch.user, ch.via === "directory" ? "directory" : "password", r.method === "recovery" ? "recovery code" : "authenticator code"); }
  redirect("/login/verify");
}

/** "I saved my recovery codes": the sign-in that set two-factor up now completes. */
export async function mfaSetupDoneAction() {
  const ch = await currentChallenge();
  if (!ch || ch.kind !== "codes" || !/-signin$/.test(ch.via)) redirect("/login?err=" + encodeURIComponent(ENDED));
  await endChallenge();
  await finishSignIn(ch.user, ch.via.startsWith("directory") ? "directory" : "password", "authenticator code (just set up)");
}

export async function mfaCancelAction() {
  const ch = await currentChallenge();
  if (ch && ch.kind !== "codes") audit(ch.user, "Cancelled the two-factor sign-in step");
  await endChallenge();
  redirect("/login");
}

/** Account page: set two-factor up (after the current password). */
export async function startMfaSetup(fd: FormData) {
  await handle(fd, async (u) => {
    const wrong = confirmCurrentPassword(u.id, String(fd.get("current") ?? ""));
    if (wrong) throw new Error(wrong);
    await beginAccountSetup(u);
    return "/account/two-factor";
  }, { who: "any" });
}

export async function accountMfaVerify(fd: FormData) {
  await handle(fd, async (u) => {
    const ch = await currentChallenge();
    if (!ch || ch.kind !== "account" || ch.user.id !== u.id) throw new Error("That set-up has ended. Start it again from your Account page.");
    const r = await verifyChallengeCode(ch, s(fd, "code"));
    if (!r.ok) throw new Error(r.error);
    return "/account/two-factor";
  }, { who: "any" });
}

export async function accountMfaDone(fd: FormData) {
  await handle(fd, async () => {
    await endChallenge();
    return "Two-factor sign-in is on. Your next sign-in will ask for a code from your app.";
  }, { who: "any" });
}

export async function disableMyMfa(fd: FormData) {
  await handle(fd, async (u) => {
    await disableOwn(u, s(fd, "code"));
    return "Two-factor sign-in is off. Remove the RAMP entry from your authenticator app.";
  }, { who: "any" });
}

export async function regenMyMfaCodes(fd: FormData) {
  await handle(fd, async (u) => {
    await showCodesOnce(u, await regenerateCodes(u, s(fd, "code")));
    return "/account/two-factor";
  }, { who: "any" });
}

/** Who must use two-factor sign-in for password and directory sign-ins (administrators). */
export async function saveMfaSettings(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const p = s(fd, "mfa_policy") as MfaPolicy;
    if (!MFA_POLICIES.includes(p)) throw new Error("Choose who must use two-factor sign-in.");
    setSetting("mfa_policy", p);
    audit(a, "Updated two-factor sign-in policy", { details: { policy: p } });
    return `Saved: ${MFA_POLICY_LABEL[p]}.`;
  });
}

export async function logoutAction() {
  const u = await signedInUser().catch(() => null);
  if (u) audit(u, "Logout");
  await destroySession();
  redirect("/login");
}

export async function changePassword(fd: FormData) {
  await handle(fd, async (u) => {
    const wrong = confirmCurrentPassword(u.id, String(fd.get("current") ?? ""));
    if (wrong) { audit(u, "Password change refused: wrong current password"); throw new Error(wrong); }
    const pw = String(fd.get("password") ?? "");
    const p = passwordProblem(pw) ?? (pw !== String(fd.get("confirm") ?? "") ? "Passwords do not match." : null);
    if (p) throw new Error(p);
    run("UPDATE users SET password_hash = ? WHERE id = ?", hashPassword(pw), u.id);
    // Whoever knew the old password may still be signed in elsewhere: those sessions end now.
    const ended = await endOtherSessions(u.id);
    audit(u, "Changed own password", { details: ended ? { other_sessions_ended: ended } : undefined });
    return ended ? `Password changed. You were signed out on ${ended} other browser${ended === 1 ? "" : "s"}.` : "Password changed.";
  }, { who: "any" });
}

/* ---------- administration ---------- */

export async function createUser(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const username = s(fd, "username"), pw = String(fd.get("password") ?? "");
    if (!/^[A-Za-z0-9._-]{3,64}$/.test(username)) throw new Error("Username must be 3–64 letters, digits, dot, dash or underscore.");
    const p = passwordProblem(pw); if (p) throw new Error(p);
    if (get("SELECT 1 AS x FROM users WHERE username = ?", username)) throw new Error("That username already exists.");
    run("INSERT INTO users(username, display_name, email, password_hash, is_admin) VALUES (?,?,?,?,?)", username, s(fd, "display_name") || username, opt(fd, "email"), hashPassword(pw), fd.get("is_admin") ? 1 : 0);
    audit(a, "Created user", { entity: "user", id: username, details: { admin: !!fd.get("is_admin") } });
    return `User ${username} created.`;
  });
}

export async function updateUser(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const id = n(fd, "user_id"), op = s(fd, "op");
    const target = get<User>("SELECT * FROM users WHERE id = ?", id);
    if (!target) throw new Error("User not found.");
    if (id === a.id && (op === "disable" || op === "revoke_admin")) throw new Error("You cannot disable or demote your own account.");
    if (target.external_org && op === "grant_admin") throw new Error("An external assessor's account can't be an administrator.");
    if (op === "enable") run("UPDATE users SET active = 1, reenabled_at = datetime('now'), disabled_reason = NULL, failed_logins = 0, locked_until = NULL WHERE id = ?", id);
    else if (op === "disable") { run("UPDATE users SET active = 0, disabled_reason = ? WHERE id = ?", `Disabled by ${a.username}`, id); run("DELETE FROM sessions WHERE user_id = ?", id); }
    else if (op === "exempt" || op === "unexempt") run("UPDATE users SET inactivity_exempt = ? WHERE id = ?", op === "exempt" ? 1 : 0, id);
    else if (op === "grant_admin" || op === "revoke_admin") run("UPDATE users SET is_admin = ?, admin_source = ? WHERE id = ?", op === "grant_admin" ? 1 : 0, op === "grant_admin" ? "manual" : null, id);
    else if (op === "unlock") run("UPDATE users SET locked_until = NULL, failed_logins = 0 WHERE id = ?", id);
    else if (op === "unlink_sso") run("UPDATE users SET oidc_iss = NULL, oidc_sub = NULL WHERE id = ?", id);
    // The next directory sign-in links it again, to whatever entry then holds its login name and email.
    else if (op === "unlink_ldap") await q.run("UPDATE users SET ldap_dn = NULL WHERE id = ?", id);
    // A lost or replaced phone: the authenticator and recovery codes go, and so do the account's sessions. With
    // two-factor required, the next sign-in sets it up again.
    else if (op === "reset_mfa") { await clearMfa(id); await q.run("DELETE FROM sessions WHERE user_id = ?", id); }
    else if (op === "reset") {
      const pw = String(fd.get("password") ?? ""); const p = passwordProblem(pw); if (p) throw new Error(p);
      run("UPDATE users SET password_hash = ?, locked_until = NULL, failed_logins = 0 WHERE id = ?", hashPassword(pw), id);
      run("DELETE FROM sessions WHERE user_id = ?", id);
    } else throw new Error("Unknown operation.");
    audit(a, `User ${op}`, { entity: "user", id: target.username });
  });
}

/** Posture reports from the organizations this one oversees: import one or more files, or remove one (administrators). */
export async function postureReportAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    if (s(fd, "op") === "delete") { deletePostureReport(a, Number(s(fd, "id"))); return withParam("/posture-reports", "ok", "Report removed."); }
    const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) throw new Error("Choose one or more posture report files.");
    const done: string[] = [];
    for (const f of files) { const r = importPostureReport(a, await f.text(), f.name); done.push(`${r.organization}${r.unit ? ` (${r.unit})` : ""} as of ${r.as_of.slice(0, 10)}`); }
    return `Imported: ${done.join("; ")}.`;
  });
}

/** Keys trusted to sign posture reports (administrators): trust one from a received report or a PEM, remove one, or require signatures. */
export async function postureKeyAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const op = s(fd, "op");
    if (op === "trust_upstream") { trustUpstreamKey(a); return "Key trusted for the organization above."; }
    if (op === "trust_report") { trustReportKey(a, Number(s(fd, "id"))); return "Key trusted. Reports it signs for this organization now show as signed by a trusted key."; }
    if (op === "remove") { untrustKey(a, s(fd, "fingerprint")); return "Key no longer trusted."; }
    if (op === "require") { setRequireSigned(a, s(fd, "on") === "1"); return s(fd, "on") === "1" ? "Reports and targets must now be signed by a key trusted for their organization." : "Unsigned reports and targets are accepted again."; }
    const f = fd.get("file");
    const pem = f instanceof File && f.size ? (f.size > 20_000 ? "" : await f.text()) : s(fd, "public_key");
    trustKey(a, { organization: s(fd, "organization"), public_key: pem, note: s(fd, "note") });
    return "Key trusted.";
  });
}

/** How often this organization reports its posture to the organization above (administrators): set, or stop tracking. */
export async function postureDutyAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    if (s(fd, "op") === "clear") { setReportingDuty(a, null); return "No longer tracking the reporting schedule."; }
    setReportingDuty(a, { every_days: Number(s(fd, "every_days")), to: s(fd, "to"), note: s(fd, "note") });
    return "Reporting schedule saved.";
  });
}

/** The statement and remarks on figures sent with this organization's posture reports (administrators). */
export async function postureRemarksAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    if (s(fd, "op") === "statement") return setPostureStatement(a, s(fd, "statement")) ? (s(fd, "statement").trim() ? "Statement saved." : "Statement removed.") : "No change.";
    const key = s(fd, "key"), text = s(fd, "remark");
    return setPostureRemark(a, key, text) ? (text.trim() ? "Remark saved." : "Remark removed.") : "No change.";
  });
}

/** Targets for received posture figures (administrators): one field per figure, blank for none. */
export async function postureTargetsAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const t: Record<string, number> = {}, shares = new Set<string>();
    for (const [k, v] of fd.entries()) {
      if (typeof v !== "string") continue;
      if (k.startsWith("share_")) shares.add(k.slice(6));
      if (k.startsWith("t_") && v.trim() !== "") { const n = Number(v); if (!Number.isFinite(n)) throw new Error("Targets are numbers."); t[k.slice(2)] = n; }
    }
    const n = setPostureTargets(a, t, shares);
    return n ? `Targets saved (${n} changed).` : "No targets changed.";
  });
}

/** Targets from the organization above: import its targets file, or remove the targets in use (administrators). */
export async function upstreamTargetsAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    if (s(fd, "op") === "clear") { clearUpstreamTargets(a); return "Targets from the organization above removed."; }
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose the targets file.");
    if (f.size > 1024 * 1024) throw new Error("A targets file is smaller than 1 MB.");
    const t = importUpstreamTargets(a, await f.text());
    return `Imported ${Object.keys(t.targets).length} target(s) from ${t.organization}.`;
  });
}

/** Pulling targets from the organization above's RAMP (administrators; connected mode): set, pull now, or stop. */
export async function upstreamSourceAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const op = s(fd, "op");
    if (op === "clear") { clearUpstreamSource(a); return "No longer pulling targets."; }
    if (op === "pull") return pullUpstreamTargets(a);
    saveUpstreamSource(a, { url: s(fd, "url"), token_env: s(fd, "token_env") });
    return "Saved. Pull now to check it, or wait for the daily pull.";
  });
}

/** Organizations expected to send posture reports, and how often (administrators). */
export async function postureExpectedAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const id = Number(s(fd, "id")) || undefined;
    if (s(fd, "op") === "delete") { deleteExpectedReporter(a, id!); return "Removed from the expected list."; }
    saveExpectedReporter(a, { id, organization: s(fd, "organization"), unit: s(fd, "unit"), every_days: Number(s(fd, "every_days")), note: s(fd, "note") });
    return id ? "Saved." : "Added to the expected list.";
  });
}

/** Who besides administrators may see reported posture (administrators). */
export async function postureViewerAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const id = n(fd, "user_id");
    if (!id) throw new Error("Choose a person.");
    setPostureViewer(a, id, s(fd, "op") !== "remove");
    return s(fd, "op") === "remove" ? "Viewer removed." : "Viewer added.";
  });
}

/** Reporting sources: overseen RAMP installations whose posture reports are pulled (administrators; connected mode). */
export async function postureSourceAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const op = s(fd, "op"), id = Number(s(fd, "id")) || undefined;
    if (op === "delete") { deletePostureSource(a, id!); return "Source removed."; }
    if (op === "pause" || op === "resume") { setPostureSourceEnabled(a, id!, op === "resume"); return op === "resume" ? "Daily pulls resumed." : "Daily pulls paused."; }
    if (op === "pull") return pullPostureSource(a, id!);
    savePostureSource(a, { id, name: s(fd, "name"), url: s(fd, "url"), token_env: s(fd, "token_env"), unit: s(fd, "unit"), fisma: !!fd.get("fisma"), systems: !!fd.get("systems"), directives: !!fd.get("directives"), include: !!fd.get("include") });
    return id ? "Source saved." : "Source added. Pull now to check it, or wait for the daily pull.";
  });
}

/** Which optional modules this organization uses (administrators). */
export async function saveModules(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const r = setModules(a, fd.getAll("module").filter((x): x is string => typeof x === "string"));
    return r.turnedOn.length || r.turnedOff.length ? `Modules saved${r.turnedOn.length ? `; on: ${r.turnedOn.join(", ")}` : ""}${r.turnedOff.length ? `; off: ${r.turnedOff.join(", ")}` : ""}.` : "No change.";
  });
}

export async function saveSettings(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const mode = s(fd, "network_mode") === "connected" ? "connected" : "airgapped";
    const before = getSetting("network_mode");
    setSetting("network_mode", mode);
    setSetting("org_name", s(fd, "org_name") || "Organization");
    const hosts = s(fd, "allowed_hosts").split(/[\s,]+/).filter((h) => /^[a-z0-9.-]+$/i.test(h));
    setSetting("allowed_hosts", hosts.join(",") || "raw.githubusercontent.com");
    setSetting("classification_banner", s(fd, "classification_banner"));
    audit(a, "Updated settings", { details: { network_mode: `${before} -> ${mode}`, allowed_hosts: hosts } });
    return "Settings saved.";
  });
}

export async function importCatalog(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose an OSCAL catalog JSON file.");
    const forced = s(fd, "rev") === "rev4" || s(fd, "rev") === "rev5" ? (s(fd, "rev") as Rev) : undefined;
    const r = loadCatalog(await f.text(), `Uploaded file ${f.name}`, forced);
    audit(a, "Imported 800-53 catalog", { details: { file: f.name, ...r } });
    return `Loaded ${r.count} ${r.rev === "rev4" ? "Rev. 4" : "Rev. 5"} controls (version ${r.version}).`;
  });
}

export async function updateCatalogOnline(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const rev: Rev = s(fd, "rev") === "rev4" ? "rev4" : "rev5";
    const res = await outboundFetch(NIST_OSCAL_BASE.replace("/rev5/", `/${rev}/`) + CATALOG_FILES[rev]);
    const text = await res.text();
    const r = loadCatalog(text, `NIST GitHub (${new Date().toISOString().slice(0, 10)})`, rev);
    audit(a, "Updated 800-53 catalog from NIST", { details: r });
    return `Loaded ${r.count} controls (version ${r.version}) from NIST.`;
  });
}

export async function installZt(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    if (s(fd, "op") === "reset") { resetZtDataset(); audit(a, "Reset ZT dataset to bundled copy"); return "Using the bundled ZT dataset."; }
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose a ZT Control Compliance Mapper .html or .json file.");
    if (f.size > 20 * 1024 * 1024) throw new Error("File is larger than 20 MB.");
    const r = installZtDataset(await f.text());
    audit(a, "Installed ZT dataset", { details: { file: f.name, ...r } });
    return `ZT dataset installed: ${r.activities} activities, ${r.controls} controls (built ${r.built}).`;
  });
}

/* ---------- organization (Prepare P-1..P-7) ---------- */

export async function setOrgTask(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const t = s(fd, "task_id");
    if (!TASKS.some((x) => x.id === t && x.level === "org")) throw new Error("Unknown organization task.");
    setTask(0, t, s(fd, "status"), a.id, s(fd, "notes"));
    audit(a, "Updated organization task", { entity: "task", id: t, details: { status: s(fd, "status") } });
  });
}

export async function saveOrgText(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    for (const k of ["risk_strategy", "risk_tolerance", "conmon_org"]) if (fd.has(k)) setSetting(k, s(fd, k));
    audit(a, "Updated organization risk strategy");
  });
}

export async function addRisk(fd: FormData) {
  await handle(fd, async (u) => {
    const id = n(fd, "system_id");
    if (id === 0) await requireAdmin(); else editor(u, sysId(fd), "record risks");
    if (!s(fd, "title")) throw new Error("Give the risk a title.");
    const lk = pickOne(fd, "likelihood", SEVERITIES, "Likelihood", "Moderate"), im = pickOne(fd, "impact", SEVERITIES, "Impact", "Moderate");
    const response = pickOne(fd, "response", ["Accept", "Avoid", "Mitigate", "Share", "Transfer"] as const, "Response", "Mitigate");
    run("INSERT INTO risk_assessments(system_id, title, threat, vulnerability, likelihood, impact, risk, response, notes) VALUES (?,?,?,?,?,?,?,?,?)",
      id, s(fd, "title").slice(0, 300), s(fd, "threat").slice(0, 2000), s(fd, "vulnerability").slice(0, 2000), lk, im, riskLevel(lk, im), response, s(fd, "notes").slice(0, 4000));
    audit(u, "Added risk", { system: id || null, entity: "risk", details: { title: s(fd, "title") } });
  });
}
export async function deleteRisk(fd: FormData) {
  await handle(fd, async (u) => {
    await deleteRiskRow(u, n(fd, "id"));
  });
}

/* ---------- systems (Prepare) ---------- */

export async function createSystem(fd: FormData) {
  await handle(fd, (u) => {
    const name = s(fd, "name");
    if (!name) throw new Error("System name is required.");
    const myRole = s(fd, "my_role") || "SO";
    if (!SYSTEM_ROLES.some((r) => r.id === myRole)) throw new Error("Choose your role on the system.");
    // The registration workflow also sends the life cycle phase, mission, registration profile, organization unit and key roles;
    // the older one-form registration sends none of them, and both work.
    const lifecycle = fd.has("lifecycle") ? pickOne(fd, "lifecycle", LIFECYCLES, "Life cycle phase", "Initiation") : null;
    const reg: Registration = { ...EMPTY_REGISTRATION, classification: s(fd, "classification"), networks: fd.getAll("networks").map(String), nss: !!fd.get("nss"),
      cloud_model: s(fd, "cloud_model"), cloud_level: s(fd, "cloud_level"), cloud_provider: s(fd, "cloud_provider"), operated_by: s(fd, "operated_by"),
      fr_type: s(fd, "fr_type"), fr_path: s(fd, "fr_path"), fr_class: s(fd, "fr_class") };
    const hasReg = JSON.stringify(reg) !== JSON.stringify(EMPTY_REGISTRATION);
    const p = hasReg ? registrationProblem(reg) : null;
    if (p) throw new Error(p);
    // Others' roles need the system owner or ISSM role (as assignRole does), or an administrator.
    const assign = (["SO", "ISSM", "ISSO", "AO"] as const).map((r) => ({ role: r, user: n(fd, `role_${r}`) })).filter((x) => x.user && !(x.user === u.id && x.role === myRole));
    const mayAssign = !!u.is_admin || myRole === "SO" || myRole === "ISSM";
    const unitId = n(fd, "org_unit_id") || null;
    if (unitId && !u.is_admin) throw new Error("Only an administrator places a system in an organization unit.");
    // The agency it supports (or N/A): the registration workflow always asks; the older one-form registration doesn't send it.
    const agency = fd.has("supported_agency") ? s(fd, "supported_agency") : null;
    if (agency !== null) { const p = agencyProblem(agency); if (p) throw new Error(p); }
    const id = tx(() => {
      const rev = s(fd, "control_rev") === "rev4" ? "rev4" : "rev5";
      const r = run("INSERT INTO systems(name, acronym, description, system_type, is_ccp, control_rev) VALUES (?,?,?,?,?,?)", name, opt(fd, "acronym"), s(fd, "description"), pickOne(fd, "system_type", SYSTEM_TYPES, "System type", "Major Application"), fd.get("is_ccp") ? 1 : 0, rev);
      const id = Number(r.lastInsertRowid);
      const role = myRole as RoleId;
      run("INSERT INTO system_roles(system_id, user_id, role) VALUES (?,?,?)", id, u.id, role);
      if (lifecycle) run("UPDATE systems SET lifecycle = ? WHERE id = ?", lifecycle, id);
      if (s(fd, "mission")) run("UPDATE systems SET mission = ? WHERE id = ?", s(fd, "mission"), id);
      if (agency) run("UPDATE systems SET supported_agency = ? WHERE id = ?", agency, id);
      if (unitId) { if (!get("SELECT 1 AS x FROM org_units WHERE id = ?", unitId)) throw new Error("Unknown organization unit."); run("UPDATE systems SET org_unit_id = ? WHERE id = ?", unitId, id); }
      if (mayAssign) for (const a of assign) {
        const t = get<{ id: number; active: number; username: string }>("SELECT id, active, username FROM users WHERE id = ?", a.user);
        if (!t || !t.active) throw new Error(`The person chosen as ${a.role} isn't an active account.`);
        run("INSERT INTO system_roles(system_id, user_id, role, source) VALUES (?,?,?, 'manual') ON CONFLICT DO NOTHING", id, t.id, a.role);
      }
      if (hasReg) initialRegistration(u, id, reg);
      return id;
    });
    audit(u, "Created system", { system: id, entity: "system", id, details: { name, role: myRole, lifecycle: lifecycle ?? undefined, agency: agency ?? undefined, unit: unitId ?? undefined,
      assigned: mayAssign && assign.length ? assign.map((a) => a.role) : undefined, skipped: !mayAssign && assign.length ? assign.map((a) => a.role) : undefined } });
    const skipped = !mayAssign && assign.length;
    return withParam(`/systems/${id}`, "ok", `System registered.${skipped ? " The other roles weren't assigned: that takes the system owner or ISSM role." : ""} Next: add its information types to categorize it (C-2).`);
  });
}

const SYSTEM_TEXT = ["name", "acronym", "description", "mission", "system_type", "lifecycle", "environment", "boundary", "interconnections", "users_description", "conmon_strategy"] as const;

export async function updateSystem(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit system details");
    const sets: string[] = [], vals: (string | number | null)[] = [];
    if (fd.has("name") && !s(fd, "name")) throw new Error("The system needs a name.");
    if (fd.has("system_type")) pickOne(fd, "system_type", SYSTEM_TYPES, "System type");
    if (fd.has("lifecycle")) pickOne(fd, "lifecycle", LIFECYCLES, "Life cycle phase");
    for (const k of SYSTEM_TEXT) if (fd.has(k)) { sets.push(`${k} = ?`); vals.push(s(fd, k)); }
    if (fd.has("supported_agency")) { const p = agencyProblem(s(fd, "supported_agency")); if (p) throw new Error(p); sets.push("supported_agency = ?"); vals.push(s(fd, "supported_agency")); }
    for (const k of ["is_ccp", "privacy_pii"]) if (fd.has(`${k}_present`)) { sets.push(`${k} = ?`); vals.push(fd.get(k) ? 1 : 0); }
    const rev = s(fd, "control_rev");
    if ((rev === "rev4" || rev === "rev5") && rev !== revFor(id)) {
      if (get("SELECT 1 AS x FROM system_controls WHERE system_id = ? LIMIT 1", id)) throw new Error("The 800-53 revision cannot change after controls are selected. Remove the selected controls first, or register a new system for the other revision.");
      sets.push("control_rev = ?", "baseline = ?"); vals.push(rev, null);
    }
    if (!sets.length) return;
    run(`UPDATE systems SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...vals, id);
    audit(u, "Updated system details", { system: id, entity: "system", id, details: { ...Object.fromEntries(SYSTEM_TEXT.filter((k) => fd.has(k)).map((k) => [k, s(fd, k).slice(0, 200)])), ...(rev ? { control_rev: rev } : {}), ...(fd.has("supported_agency") ? { supported_agency: s(fd, "supported_agency") } : {}) } });
  });
}

export async function registerSystem(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SO", "ISSM"], "register the system");
    run("UPDATE systems SET registered_at = datetime('now') WHERE id = ?", id);
    setTask(id, "P-18", "Complete", u.id);
    audit(u, "Registered system (P-18)", { system: id });
    return "System registered.";
  });
}

export async function setStep(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SO", "ISSM", "AO"], "change the current RMF step");
    run("UPDATE systems SET current_step = ? WHERE id = ?", s(fd, "step"), id);
    audit(u, "Changed RMF step", { system: id, details: { step: s(fd, "step") } });
  });
}

export async function assignRole(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SO", "ISSM"], "assign roles");
    const role = s(fd, "role");
    if (!SYSTEM_ROLES.some((r) => r.id === role)) throw new Error("Unknown role.");
    const target = get<User>("SELECT * FROM users WHERE id = ?", n(fd, "user_id"));
    if (!target) throw new Error("User not found.");
    if (!target.active) throw new Error("That account is disabled.");
    // An assignment by hand takes over a group-granted one, so losing the group no longer removes it.
    run("INSERT INTO system_roles(system_id, user_id, role, source) VALUES (?,?,?, 'manual') ON CONFLICT(system_id, user_id, role) DO UPDATE SET source = 'manual'", id, target.id, role);
    audit(u, "Assigned role", { system: id, details: { user: target.username, role } });
  });
}
export async function removeRole(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SO", "ISSM"], "remove roles");
    run("DELETE FROM system_roles WHERE system_id = ? AND user_id = ? AND role = ?", id, n(fd, "user_id"), s(fd, "role"));
    audit(u, "Removed role", { system: id, details: { user_id: n(fd, "user_id"), role: s(fd, "role") } });
    // An appointment ends with the role, unless the person still holds it through an organization unit.
    if (!get("SELECT 1 AS x FROM effective_roles WHERE system_id = ? AND user_id = ? AND role = ?", id, n(fd, "user_id"), s(fd, "role"))) removeAppointment(u, id, n(fd, "user_id"), s(fd, "role"));
  });
}

export async function setTaskStatus(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, [...EDITOR_ROLES, "AO", "AODR", "SCA"], "update RMF tasks");
    // A step's whole task table saves at once (TaskList): task_ids names the rows, status:<id> holds each choice,
    // and only the rows that changed are written and audited.
    const ids = fd.getAll("task_ids").map(String);
    if (ids.length) {
      const cur = taskStatuses(id);
      const changed = ids.filter((t) => fd.has(`status:${t}`) && s(fd, `status:${t}`) !== (cur.get(t)?.status ?? "Not Started"));
      // Check every row before writing any, so a bad row leaves the table as it was.
      for (const t of changed) {
        if (!TASKS.some((x) => x.id === t)) throw new Error("Unknown task");
        if (!isOneOf(TASK_STATUSES, s(fd, `status:${t}`))) throw new Error("Choose a task status.");
      }
      for (const t of changed) {
        setTask(id, t, s(fd, `status:${t}`), u.id);
        audit(u, "Updated RMF task", { system: id, entity: "task", id: t, details: { status: s(fd, `status:${t}`) } });
      }
      return changed.length ? `${changed.length} task status${changed.length === 1 ? "" : "es"} saved.` : "No task status changed.";
    }
    setTask(id, s(fd, "task_id"), s(fd, "status"), u.id, fd.has("notes") ? s(fd, "notes") : undefined);
    audit(u, "Updated RMF task", { system: id, entity: "task", id: s(fd, "task_id"), details: { status: s(fd, "status") } });
    return undefined;
  });
}

export async function addComponent(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id);
    if (!s(fd, "name")) throw new Error("Name the component.");
    run("INSERT INTO components(system_id, name, kind, vendor, version, location, ip_or_fqdn, notes) VALUES (?,?,?,?,?,?,?,?)", id, s(fd, "name").slice(0, 300), pickOne(fd, "kind", INV_KINDS, "Kind", "Hardware"), s(fd, "vendor"), s(fd, "version"), s(fd, "location"), s(fd, "ip_or_fqdn"), s(fd, "notes"));
    audit(u, "Added component", { system: id, details: { name: s(fd, "name") } });
  });
}
export async function deleteComponent(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id);
    run("DELETE FROM components WHERE id = ? AND system_id = ?", n(fd, "id"), id);
    run("UPDATE crypto_items SET component_id = NULL WHERE component_id = ?", n(fd, "id"));
    run("UPDATE media_sanitization SET component_id = NULL WHERE component_id = ?", n(fd, "id"));
    run("UPDATE maintenance_records SET component_id = NULL WHERE component_id = ?", n(fd, "id"));
    integRecomputeSystem(id);
    audit(u, "Deleted component", { system: id, id: n(fd, "id") });
    return "Component deleted.";
  });
}

/* ---------- Categorize ---------- */

export async function addInfoType(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit categorization");
    let typeId = n(fd, "info_type_id");
    if (s(fd, "custom_name")) {
      const r = run("INSERT INTO info_types(code, name, category, conf, integ, avail, custom) VALUES (?,?,?,?,?,?,1)", s(fd, "custom_code") || "Custom", s(fd, "custom_name"), "Organization-defined", s(fd, "conf") || "Low", s(fd, "integ") || "Low", s(fd, "avail") || "Low");
      typeId = Number(r.lastInsertRowid);
    }
    const t = get<{ conf: string; integ: string; avail: string; name: string; retired: number }>("SELECT * FROM info_types WHERE id = ?", typeId);
    if (!t) throw new Error("Choose an information type.");
    if (t.retired) throw new Error("That information type is no longer offered: it doesn't match SP 800-60. Choose its SP 800-60 type.");
    run("INSERT INTO system_info_types(system_id, info_type_id, conf, integ, avail) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING", id, typeId, t.conf, t.integ, t.avail);
    recomputeCategorization(id);
    run("UPDATE systems SET categorization_status = 'draft' WHERE id = ?", id);
    audit(u, "Added information type", { system: id, details: { type: t.name } });
  });
}

export async function updateInfoType(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit categorization");
    const rid = n(fd, "id");
    if (s(fd, "op") === "remove") run("DELETE FROM system_info_types WHERE id = ? AND system_id = ?", rid, id);
    else {
      for (const k of ["conf", "integ", "avail"]) if (!IMPACT.includes(s(fd, k) as never)) throw new Error("Impact must be Low, Moderate or High.");
      run("UPDATE system_info_types SET conf = ?, integ = ?, avail = ?, justification = ? WHERE id = ? AND system_id = ?", s(fd, "conf"), s(fd, "integ"), s(fd, "avail"), s(fd, "justification"), rid, id);
    }
    recomputeCategorization(id);
    run("UPDATE systems SET categorization_status = 'draft' WHERE id = ?", id);
    audit(u, s(fd, "op") === "remove" ? "Removed information type" : "Adjusted information type impact", { system: id, id: rid });
  });
}

export async function saveCategorization(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit categorization");
    const sys = getSystem(id)!;
    const pick = (k: "conf" | "integ" | "avail") => { const v = s(fd, k); return IMPACT.includes(v as never) ? v : sys[k]; };
    run("UPDATE systems SET conf = ?, integ = ?, avail = ?, categorization_justification = ?, categorization_status = 'draft', updated_at = datetime('now') WHERE id = ?", pick("conf"), pick("integ"), pick("avail"), s(fd, "categorization_justification"), id);
    setTask(id, "C-2", "In Progress", u.id);
    audit(u, "Updated security categorization", { system: id, details: { conf: pick("conf"), integ: pick("integ"), avail: pick("avail") } });
  });
}

/* ---------- Workflows ---------- */

export async function submitWorkflow(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd), kind = s(fd, "kind");
    const def = WORKFLOWS[kind];
    if (!def) throw new Error("Unknown workflow.");
    assertRole(u, id, def.submitRoles, `submit the ${def.name}`);
    if (activeWorkflow(id, kind)) throw new Error(`A ${def.name} review is already in progress.`);
    const sys = getSystem(id)!;
    if (kind === "categorization" && !(sys.conf && sys.integ && sys.avail)) throw new Error("Set confidentiality, integrity and availability impact first.");
    if (kind === "ssp" && !get("SELECT 1 AS x FROM system_controls WHERE system_id = ?", id)) throw new Error("Select a control baseline first.");
    if (kind === "authorization" && readinessGateOn()) {
      const r = packageReadiness(id);
      if (!r.ready) throw new Error(`The package isn't ready: ${r.failing.map((c) => `${c.title} (${c.task})`).join("; ")}. See Package readiness on this page.`);
    }
    const wid = tx(() => {
      const r = run("INSERT INTO workflows(system_id, kind, submitted_by, ref_id) VALUES (?,?,?,?)", id, kind, u.id, fd.has("ref_id") ? n(fd, "ref_id") : null);
      const wid = Number(r.lastInsertRowid);
      run("INSERT INTO workflow_events(workflow_id, stage, role, action, user_id, comment) VALUES (?,?,?,?,?,?)", wid, -1, null, "Submitted", u.id, s(fd, "comment"));
      if (kind === "categorization") run("UPDATE systems SET categorization_status = 'in review' WHERE id = ?", id);
      if (TASKS.some((t) => t.id === def.task)) setTask(id, def.task, "In Progress", u.id); // program sign-offs cite a rule, not an RMF task
      return wid;
    });
    audit(u, `Submitted ${def.name} for review`, { system: id, entity: "workflow", id: wid });
    teamsNotice("review_submitted", id, `${def.name} is waiting on the ${roleName(def.stages[0])}`, [["Submitted by", u.display_name], ["Stage", roleName(def.stages[0])]], "/approvals");
    if (!(await roleHeldByOthers(id, def.stages[0], u.id))) return `${def.name} submitted, but no one else holds the ${roleName(def.stages[0])} role on this system, so it waits until someone does. Assign one on the Prepare step.`;
    return `${def.name} submitted to ${def.stages[0]} for review.`;
  });
}

export async function decideWorkflow(fd: FormData) {
  await handle(fd, (u) => {
    const w = get<{ id: number; system_id: number; kind: string; stage: number; status: string; ref_id: number | null }>("SELECT * FROM workflows WHERE id = ?", n(fd, "workflow_id"));
    if (!w || w.status !== "In Review") throw new Error("This review is not open.");
    const def = WORKFLOWS[w.kind];
    const role = stageRole(w as never)!;
    assertRole(u, w.system_id, [role], `act on the ${role} review stage`);
    assertReviewSeparation(u, w.id);
    const action = s(fd, "decision");
    if (w.kind === "authorization" && role === "AO" && action === "approve") throw new Error("Use the authorization decision form to approve the package.");
    tx(() => {
      if (action === "return") {
        run("UPDATE workflows SET status = 'Returned', closed_at = datetime('now') WHERE id = ?", w.id);
        if (w.kind === "categorization") run("UPDATE systems SET categorization_status = 'returned' WHERE id = ?", w.system_id);
      } else if (action === "approve") {
        const last = w.stage >= def.stages.length - 1;
        if (last) {
          run("UPDATE workflows SET status = 'Approved', closed_at = datetime('now') WHERE id = ?", w.id);
          if (TASKS.some((t) => t.id === def.task)) setTask(w.system_id, def.task, "Complete", u.id);
          if (w.kind === "categorization") { run("UPDATE systems SET categorization_status = 'approved' WHERE id = ?", w.system_id); setTask(w.system_id, "C-2", "Complete", u.id); }
          if (w.kind === "sap" && w.ref_id) run("UPDATE assessments SET status = CASE WHEN status = 'Planned' THEN 'Planned' ELSE status END WHERE id = ?", w.ref_id);
        } else run("UPDATE workflows SET stage = stage + 1 WHERE id = ?", w.id);
      } else throw new Error("Choose approve or return.");
      run("INSERT INTO workflow_events(workflow_id, stage, role, action, user_id, comment) VALUES (?,?,?,?,?,?)", w.id, w.stage, role, action === "approve" ? "Approved" : "Returned", u.id, s(fd, "comment"));
    });
    audit(u, `${action === "approve" ? "Approved" : "Returned"} ${def.name} (${role})`, { system: w.system_id, entity: "workflow", id: w.id, details: { comment: s(fd, "comment") } });
    const next = action === "approve" && w.stage < def.stages.length - 1 ? def.stages[w.stage + 1] : null;
    if (next) teamsNotice("review_submitted", w.system_id, `${def.name} is waiting on the ${roleName(next)}`, [["Approved by", `${u.display_name} (${role})`], ["Stage", roleName(next)]], "/approvals");
    else teamsNotice("review_decided", w.system_id, `${def.name} ${action === "approve" ? "approved" : "returned to the submitter"}`, [["Decided by", `${u.display_name} (${role})`]], `/systems/${w.system_id}`);
    return action === "approve" ? "Approved." : "Returned to submitter.";
  });
}

export async function cancelWorkflow(fd: FormData) {
  await handle(fd, (u) => {
    const w = get<{ id: number; system_id: number; kind: string; status: string; submitted_by: number }>("SELECT * FROM workflows WHERE id = ?", n(fd, "workflow_id"));
    if (!w || w.status !== "In Review") throw new Error("This review is not open.");
    if (w.submitted_by !== u.id) assertRole(u, w.system_id, ["ISSM", "SO"], "cancel this review");
    run("UPDATE workflows SET status = 'Cancelled', closed_at = datetime('now') WHERE id = ?", w.id);
    run("INSERT INTO workflow_events(workflow_id, stage, action, user_id, comment) VALUES (?,?,?,?,?)", w.id, -1, "Cancelled", u.id, s(fd, "comment"));
    if (w.kind === "categorization") run("UPDATE systems SET categorization_status = 'draft' WHERE id = ?", w.system_id);
    audit(u, "Cancelled review", { system: w.system_id, entity: "workflow", id: w.id });
  });
}

/* ---------- Select ---------- */

export async function selectBaseline(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "select controls");
    const sys = getSystem(id)!;
    if (sys.categorization_status !== "approved" && !fd.get("force")) throw new Error("The security categorization has not been approved (C-3). Tick 'proceed anyway' to select a baseline before approval.");
    const r = applyBaseline(id, s(fd, "baseline"));
    setTask(id, "S-1", "Complete", u.id);
    audit(u, "Applied control baseline", { system: id, details: { baseline: s(fd, "baseline"), ...r } });
    return `Baseline applied: ${r.added} controls added${r.skipped ? `, ${r.skipped} not in catalog` : ""}.`;
  });
}

/** Starts a system with no controls yet from a saved template (system-templates.ts). */
export async function applySystemTemplate(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd); editor(u, id, "select controls");
    const sys = getSystem(id)!;
    if (sys.categorization_status !== "approved" && !fd.get("force")) throw new Error("The security categorization has not been approved (C-3). Tick 'proceed anyway' to apply a template before approval.");
    const msg = await applyTemplate(u, id, n(fd, "template_id"));
    setTask(id, "S-1", "Complete", u.id);
    return withParam(`/systems/${id}/select`, "ok", msg);
  });
}

/** Saves a system's control selection as a template (administrators and the system's ISSM). */
export async function saveSystemTemplate(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd);
    const tid = await saveTemplate(u, id, { name: s(fd, "name"), description: s(fd, "description"), statements: !!fd.get("statements"), params: !!fd.get("params") });
    return withParam(`/organization/templates#t-${tid}`, "ok", `Saved the template ${s(fd, "name")}.`);
  });
}

export async function updateSystemTemplate(fd: FormData) {
  await handle(fd, async (u) => { await updateTemplate(u, n(fd, "id"), s(fd, "name"), s(fd, "description")); return "Template saved."; });
}

export async function deleteSystemTemplate(fd: FormData) {
  await handle(fd, async (u) => `Deleted the template ${await deleteTemplate(u, n(fd, "id"))}.`);
}

export async function selectOverlay(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "apply overlays");
    const r = applyOverlay(id, s(fd, "overlay"));
    setTask(id, "S-2", "In Progress", u.id);
    audit(u, "Applied overlay", { system: id, details: { overlay: s(fd, "overlay"), ...r } });
    return `Overlay applied: ${r.added} controls added${r.skipped ? `, ${r.skipped} skipped (withdrawn or not in catalog)` : ""}.`;
  });
}

export async function addControl(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "add controls");
    const ids = s(fd, "control_ids").split(/[\s,;]+/).filter(Boolean).map((x) => cidFor(id, x));
    let added = 0; const missing: string[] = [];
    for (const c of ids) {
      if (!get("SELECT 1 AS x FROM controls WHERE id = ? AND rev = ? AND withdrawn = 0", c, revFor(id))) { missing.push(bareId(c).toUpperCase()); continue; }
      added += Number(run("INSERT INTO system_controls(system_id, control_id, origin, tailoring_justification) VALUES (?,?, 'added', ?) ON CONFLICT DO NOTHING", id, c, s(fd, "justification")).changes);
    }
    audit(u, "Added controls (tailoring)", { system: id, details: { ids, added } });
    return `${added} control(s) added.${missing.length ? ` Not found or withdrawn: ${missing.join(", ")}` : ""}`;
  });
}

export async function tailorControl(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "tailor controls");
    const c = s(fd, "control_id"), include = s(fd, "included") === "1";
    if (!include && !s(fd, "tailoring_justification")) throw new Error("A justification is required to tailor out a control (S-2).");
    if (s(fd, "op") === "delete") {
      const row = get<{ origin: string }>("SELECT origin FROM system_controls WHERE system_id = ? AND control_id = ?", id, c);
      if (row?.origin === "baseline") throw new Error("Baseline controls cannot be deleted; tailor them out with a justification instead.");
      run("DELETE FROM system_controls WHERE system_id = ? AND control_id = ?", id, c);
    } else run("UPDATE system_controls SET included = ?, tailoring_justification = ?, updated_at = datetime('now') WHERE system_id = ? AND control_id = ?", include ? 1 : 0, s(fd, "tailoring_justification"), id, c);
    audit(u, include ? "Tailored control in" : "Tailored control out", { system: id, entity: "control", id: c, details: { justification: s(fd, "tailoring_justification") } });
  });
}

/* ---------- Implement ---------- */

export async function updateControl(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd), c = s(fd, "control_id");
    editor(u, id, "document control implementation");
    const cur = get<{ control_type: string; impl_status: string; updated_at: string | null; impl_statement: string; copied_from: string | null; inherited_from: number | null }>(
      "SELECT control_type, impl_status, updated_at, impl_statement, copied_from, inherited_from FROM system_controls WHERE system_id = ? AND control_id = ?", id, c);
    if (!cur) throw new Error("Control is not selected for this system.");
    assertFresh(fd, cur.updated_at, "This control's implementation");
    // A copied statement keeps its mark until its text changes (the database clears it then) or the person says it is
    // right for this system. A browser sends a text box's line endings its own way, so text that reads the same is
    // stored as it was, and is not taken for a change.
    const statement = cur.copied_from && sameText(s(fd, "impl_statement"), cur.impl_statement) ? cur.impl_statement : s(fd, "impl_statement");
    const reviewed = !!cur.copied_from && !!fd.get("copy_reviewed");
    const implStatus = pickOne(fd, "impl_status", IMPL_STATUSES, "Implementation status", cur.impl_status as (typeof IMPL_STATUSES)[number]);
    const params: Record<string, string> = {};
    for (const [k, v] of fd.entries()) if (k.startsWith("param:") && String(v).trim()) params[k.slice(6)] = String(v).trim();
    const type = pickOne(fd, "control_type", CONTROL_TYPES, "Control type", cur.control_type as (typeof CONTROL_TYPES)[number]) as string;
    const rawFrom = type === "System-Specific" ? "" : s(fd, "inherited_from");
    let ext: number | null = null;
    if (rawFrom.startsWith(CRM_PROVIDER_PREFIX)) {
      ext = Number(rawFrom.slice(CRM_PROVIDER_PREFIX.length)) || null;
      if (!ext || !get("SELECT 1 AS x FROM external_providers WHERE id = ? AND system_id = ?", ext, id)) throw new Error("Choose an external provider recorded for this system.");
    }
    let from: number | null = ext ? null : Number(rawFrom) || null;
    if (type === "Common" && !from && !ext) throw new Error("Choose the common control provider this control is inherited from.");
    if (from) {
      const p = get<{ is_ccp: number; disposed_at: string | null }>("SELECT is_ccp, disposed_at FROM systems WHERE id = ?", from);
      // The rule of a bulk change: a decommissioned provider can't be newly chosen (one the control already has stays).
      const problem = providerProblem(p, cur.inherited_from, from);
      if (problem) throw new Error(problem);
      if (!get("SELECT 1 AS x FROM system_controls WHERE system_id = ? AND control_id = ? AND offered_as_common = 1", from, c)) throw new Error("That provider does not offer this control as common.");
      if (from === id) from = null;
    }
    run(
      `UPDATE system_controls SET impl_status = ?, impl_statement = ?, responsible_role = ?, param_values = ?, planned_date = ?, control_type = ?, inherited_from = ?,
         offered_as_common = ?, assess_frequency_days = ?, provider_id = ?,${reviewed ? " copied_from = NULL, copied_at = NULL," : ""} updated_at = datetime('now') WHERE system_id = ? AND control_id = ?`,
      implStatus, statement, s(fd, "responsible_role"), JSON.stringify(params), optDate(fd, "planned_date", "Planned date"), type, from,
      fd.get("offered_as_common") ? 1 : 0, Math.max(1, n(fd, "assess_frequency_days") || 365), ext, id, c,
    );
    audit(u, "Updated control implementation", { system: id, entity: "control", id: c, details: { impl_status: s(fd, "impl_status"), control_type: type, ...(reviewed ? { copy_reviewed: cur.copied_from } : {}) } });
  });
}

/**
 * Change the controls ticked on the Controls tab in one go: implementation status, responsible role, planned completion,
 * assessment frequency and inheritance, or mark their copied statements as reviewed. The rules are in bulkUpdate; the
 * controls left alone are named in the message.
 */
export async function bulkUpdateControls(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd);
    const change: BulkChange = {};
    const status = pickOne(fd, "bulk_impl_status", IMPL_STATUSES, "Implementation status");
    if (status) change.impl_status = status;
    if (s(fd, "bulk_role")) change.responsible_role = s(fd, "bulk_role");
    const date = optDate(fd, "bulk_planned_date", "Planned completion");
    if (date) change.planned_date = date;
    if (s(fd, "bulk_frequency")) change.assess_frequency_days = Number(s(fd, "bulk_frequency"));
    const inherit = s(fd, "bulk_inherit");
    if (inherit === "own") change.inherit = "own";
    else if (inherit) {
      const m = /^(common|hybrid):(\d+)$/.exec(inherit);
      if (!m) throw new Error("Inheritance: choose one of the listed values.");
      change.inherit = { type: m[1] === "common" ? "Common" : "Hybrid", provider: Number(m[2]) };
    }
    if (fd.get("bulk_reviewed")) change.reviewed = true;
    return bulkMessage(bulkUpdate(u, id, fd.getAll("ids").map((x) => String(x).trim()).filter(Boolean), change));
  });
}

/**
 * Copy the ticked implementation statements into a system, from another system or from the organization's standard
 * statements. The rules are in copyStatements; what was copied and what was left alone are named in the message.
 */
export async function copyStatementsAction(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd);
    const source = parseSource(s(fd, "source"));
    if (!source) throw new Error("Choose where to copy from.");
    const { plan, name } = copyStatements(u, id, source, fd.getAll("ids").map(String), fd.getAll("replace").map(String), { role: !!fd.get("with_role"), params: !!fd.get("with_params") });
    return copyMessage(plan, name);
  });
}

/** Read the statements in a Word SSP uploaded to this system, then show what copying them would do. */
export async function importSspAction(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd);
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose a Word document (.docx).");
    const r = await importSspDocx(u, id, f.name, Buffer.from(await f.arrayBuffer()));
    return withParam(`/systems/${id}/controls/copy?source=file:${r.id}`, "ok",
      `Found statements for ${r.report.found} control${r.report.found === 1 ? "" : "s"}; ${r.report.matched} ${r.report.matched === 1 ? "is" : "are"} selected for this system. Tick the ones to bring in below.`);
  });
}

export async function removeSspImportAction(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd);
    await removeSspImport(u, id, n(fd, "import_id"));
    return withParam(`/systems/${id}/controls/copy`, "ok", "Removed the statements read from that Word file. Statements already copied stay.");
  });
}

/** Set, change or (left blank) remove the organization's standard implementation statement for a catalog control. Administrators only. */
export async function orgStatementAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const cid = s(fd, "control_id");
    assertFresh(fd, orgStatement(cid)?.updated_at, "This standard statement");
    const r = saveOrgStatement(a, cid, String(fd.get("statement") ?? ""), s(fd, "note"));
    return r === "saved" ? "Standard statement saved." : r === "removed" ? "Standard statement removed." : "No changes to save.";
  });
}

/** Import an SCTM / control-status CSV (Control ID, Implementation Status, Assessment Result, Implementation Statement). */
export async function importSctm(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd); editor(u, id, "import an SCTM");
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
    if (f.size > 20 * 1024 * 1024) throw new Error("The file is larger than 20 MB.");
    const { rows } = readTable(f.name, Buffer.from(await f.arrayBuffer()), hasColumns(/control.?(id|number|identifier)|^control$/i));
    const hi = rows.findIndex((r) => r.some((c) => /control.?(id|number|identifier)|^control$/i.test(c.trim())));
    if (hi < 0) throw new Error("No header row with a Control ID column was found.");
    const h = rows[hi].map((x) => x.trim().toLowerCase());
    const col = (re: RegExp) => h.findIndex((x) => re.test(x));
    const ci = col(/control.?(id|number|identifier)|^control$/), si = col(/implementation.?status|^status$|compliance/), ri = col(/assessment.?result|test.?result|^result$/), ti = col(/implementation.?(statement|narrative|description)|narrative/);
    const map: Record<string, string> = { implemented: "Implemented", "partially implemented": "Partially Implemented", partial: "Partially Implemented", planned: "Planned", "not implemented": "Not Implemented", "not applicable": "Not Applicable", "n/a": "Not Applicable", inherited: "Implemented", "alternative implementation": "Alternative Implementation" };
    const rmap: Record<string, string> = { satisfied: "Satisfied", compliant: "Satisfied", pass: "Satisfied", "other than satisfied": "Other Than Satisfied", "non-compliant": "Other Than Satisfied", fail: "Other Than Satisfied", "not satisfied": "Other Than Satisfied", "not applicable": "Not Applicable", "n/a": "Not Applicable" };
    let updated = 0, unknown = 0;
    tx(() => {
      for (const r of rows.slice(hi + 1)) {
        const raw = r[ci]?.trim(); if (!raw) continue;
        const cid = cidFor(id, raw);
        if (!get("SELECT 1 AS x FROM system_controls WHERE system_id = ? AND control_id = ?", id, cid)) { unknown++; continue; }
        const st = si >= 0 ? map[r[si]?.trim().toLowerCase() ?? ""] : undefined;
        const rs = ri >= 0 ? rmap[r[ri]?.trim().toLowerCase() ?? ""] : undefined;
        const tx_ = ti >= 0 ? r[ti]?.trim() : "";
        run(`UPDATE system_controls SET impl_status = COALESCE(?, impl_status), assess_status = COALESCE(?, assess_status), impl_statement = CASE WHEN ? <> '' THEN ? ELSE impl_statement END, updated_at = datetime('now') WHERE system_id = ? AND control_id = ?`,
          st ?? null, rs ?? null, tx_ ?? "", tx_ ?? "", id, cid);
        updated++;
      }
    });
    audit(u, "Imported SCTM", { system: id, details: { file: f.name, updated, unknown } });
    return `SCTM imported: ${updated} controls updated, ${unknown} rows skipped (not selected for this system).`;
  });
}


/* ---------- Assess ---------- */

export async function createAssessment(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SCA", "ISSM", "SO", "AO"], "plan an assessment");
    const scope = s(fd, "scope_mode");
    checkAssessor(id, n(fd, "assessor_id") || null);
    const kind = pickOne(fd, "kind", ASSESSMENT_KINDS, "Type", "Initial"), start = optDate(fd, "start_date", "Start"), end = optDate(fd, "end_date", "End");
    if (start && end && end < start) throw new Error("The end date is before the start date.");
    const ids = scope === "list" ? s(fd, "control_ids").split(/[\s,;]+/).filter(Boolean).map((x) => cidFor(id, x)) : assessmentScope(id, scope, { end });
    const r = run("INSERT INTO assessments(system_id, name, kind, assessor_id, independent, start_date, end_date, scope, methodology, control_ids) VALUES (?,?,?,?,?,?,?,?,?,?)",
      id, s(fd, "name") || "Security Control Assessment", kind, n(fd, "assessor_id") || null, fd.get("independent") ? 1 : 0, start, end, s(fd, "scope"), s(fd, "methodology"), JSON.stringify(ids));
    setTask(id, "A-1", n(fd, "assessor_id") ? "Complete" : "In Progress", u.id);
    setTask(id, "A-2", "In Progress", u.id);
    audit(u, "Created assessment plan", { system: id, entity: "assessment", id: Number(r.lastInsertRowid), details: { controls: ids.length } });
    return `/systems/${id}/assess/${r.lastInsertRowid}`;
  });
}

export async function updateAssessment(fd: FormData) {
  await handle(fd, (u) => {
    const a = get<{ id: number; system_id: number; control_ids: string; assessor_id: number | null }>("SELECT * FROM assessments WHERE id = ?", n(fd, "assessment_id"));
    if (!a) throw new Error("Assessment not found.");
    assertRole(u, a.system_id, ["SCA", "ISSM"], "edit the assessment");
    checkAssessor(a.system_id, n(fd, "assessor_id") || null, a.assessor_id);
    const status = pickOne(fd, "status", ASSESSMENT_STATUSES, "Status", "Planned"), kind = pickOne(fd, "kind", ASSESSMENT_KINDS, "Type", "Initial");
    const start = optDate(fd, "start_date", "Start"), end = optDate(fd, "end_date", "End");
    if (start && end && end < start) throw new Error("The end date is before the start date.");
    run("UPDATE assessments SET name = ?, kind = ?, status = ?, assessor_id = ?, start_date = ?, end_date = ?, scope = ?, methodology = ?, summary = ? WHERE id = ?",
      s(fd, "name") || "Security Control Assessment", kind, status, n(fd, "assessor_id") || null, start, end, s(fd, "scope"), s(fd, "methodology"), s(fd, "summary"), a.id);
    if (status === "In Progress") setTask(a.system_id, "A-3", "In Progress", u.id);
    if (status === "Complete") finalizeAssessment(a.id, a.system_id, u);
    audit(u, "Updated assessment", { system: a.system_id, entity: "assessment", id: a.id, details: { status } });
  });
}

/** Roll objective/control results up to the system's control assessment status. */
function finalizeAssessment(aid: number, systemId: number, u: User) {
  const res = all<{ control_id: string; objective_id: string; result: string; assessed_at: string }>("SELECT control_id, objective_id, result, assessed_at FROM assessment_results WHERE assessment_id = ?", aid);
  const by = new Map<string, string[]>();
  for (const r of res) (by.get(r.control_id) ?? by.set(r.control_id, []).get(r.control_id)!).push(r.result);
  tx(() => {
    for (const [c, list] of by) {
      const st = list.includes("Other Than Satisfied") ? "Other Than Satisfied" : list.every((x) => x === "Not Applicable") ? "Not Applicable" : "Satisfied";
      run("UPDATE system_controls SET assess_status = ?, last_assessed = date('now'), reassess_change_id = NULL WHERE system_id = ? AND control_id = ?", st, systemId, c);
    }
  });
  setTask(systemId, "A-3", "Complete", u.id);
  setTask(systemId, "A-4", "In Progress", u.id);
}

export async function recordResult(fd: FormData) {
  await handle(fd, (u) => {
    const a = get<{ id: number; system_id: number; status: string; control_ids: string }>("SELECT * FROM assessments WHERE id = ?", n(fd, "assessment_id"));
    if (!a) throw new Error("Assessment not found.");
    assertRole(u, a.system_id, ["SCA"], "record assessment results");
    { const scope: string[] = (() => { try { return JSON.parse(a.control_ids || "[]"); } catch { return []; } })();
      if (scope.length && !scope.includes(s(fd, "control_id"))) throw new Error("That control is not in this assessment's scope."); }
    if (a.status === "Complete") throw new Error("This assessment is complete; reopen it to change results.");
    const c = s(fd, "control_id"), objective = s(fd, "objective_id");
    const result = pickOne(fd, "result", ASSESS_RESULTS, "Result");
    if (!result) { run("DELETE FROM assessment_results WHERE assessment_id = ? AND control_id = ? AND objective_id = ?", a.id, c, objective); return "Result cleared."; }
    if (result === "Other Than Satisfied" && !s(fd, "finding")) throw new Error("Describe the finding for an Other Than Satisfied result.");
    run(`INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding, severity, assessed_by) VALUES (?,?,?,?,?,?,?,?,?)
         ON CONFLICT(assessment_id, control_id, objective_id) DO UPDATE SET result = excluded.result, methods = excluded.methods, evidence = excluded.evidence, finding = excluded.finding, severity = excluded.severity, assessed_by = excluded.assessed_by, assessed_at = datetime('now')`,
      a.id, c, objective, result, fd.getAll("methods").map(String).join(", "), s(fd, "evidence"), s(fd, "finding"), pickOne(fd, "severity", SEVERITIES, "Severity") || null, u.id);
    if (a.status === "Planned") run("UPDATE assessments SET status = 'In Progress' WHERE id = ?", a.id);
    audit(u, "Recorded assessment result", { system: a.system_id, entity: "control", id: c + (objective ? `/${objective}` : ""), details: { result } });
    return `Result saved for ${c.toUpperCase()}${objective ? " " + objective : ""}.`;
  });
}

export async function generatePoams(fd: FormData) {
  await handle(fd, (u) => {
    const r = generatePoamsFromAssessment(u, n(fd, "assessment_id"));
    return `${r.made} POA&M item(s) created from ${r.findings} finding(s).`;
  });
}

/* ---------- POA&M ---------- */

export async function savePoam(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, [...EDITOR_ROLES, "SCA"], "edit POA&M items");
    const pid = n(fd, "poam_id");
    if (pid) assertPoamEditable(pid);
    // Exact values only: lists treat only Open and Ongoing as open, so any other text would close an item unvalidated (AC-5).
    const status = pickOne(fd, "status", POAM_STATUSES, "Status", "Open") as string;
    if (status === "Risk Accepted") assertRole(u, id, ["AO", "AODR"], "accept risk on a POA&M item");
    if (status === "Risk Accepted" && !s(fd, "risk_acceptance")) throw new Error("Document the AO's risk acceptance rationale.");
    const acceptExpires = optDate(fd, "acceptance_expires", "Acceptance expires");
    const cid = s(fd, "control_id") ? cidFor(id, s(fd, "control_id")) : null;
    const vals = [cid, s(fd, "weakness"), s(fd, "description"), s(fd, "source") || "Self-Identified", pickOne(fd, "severity", SEVERITIES, "Severity", "Moderate"), pickOne(fd, "likelihood", SEVERITIES, "Likelihood") || null, pickOne(fd, "impact", SEVERITIES, "Impact") || null, status, s(fd, "poc"), s(fd, "resources"), optDate(fd, "scheduled_completion", "Scheduled completion"), s(fd, "remediation_plan"), s(fd, "risk_acceptance")];
    if (!s(fd, "weakness")) throw new Error("Weakness description is required.");
    // A new item with no scheduled completion gets the remediation timeline's for its severity (RA-5 d).
    if (!pid && !vals[10]) vals[10] = timelineDue(new Date().toISOString().slice(0, 10), vals[4] as string, remediationTimelines());
    // Separation of duties (AC-5): closing an item in scope waits for validation by a second person; the rest of the edit is saved.
    const before = pid ? get<{ status: string; severity: string; updated_at: string; acceptance_expires: string | null }>("SELECT status, severity, updated_at, acceptance_expires FROM poam_items WHERE id = ? AND system_id = ?", pid, id) : null;
    // An item on another system is not found: every write below is for this system's item only.
    if (pid && !before) throw new Error("POA&M item not found.");
    if (pid) assertFresh(fd, before?.updated_at, "This POA&M item");
    // A risk acceptance expires within a year (RA-3, PM-9): a new acceptance or a changed expiry records the AO and the day.
    const today = new Date().toISOString().slice(0, 10);
    const renewAcceptance = status === "Risk Accepted" && (before?.status !== "Risk Accepted" || (acceptExpires ?? null) !== (before?.acceptance_expires ?? null));
    if (status === "Risk Accepted" && (renewAcceptance || !acceptExpires)) { const pr = acceptanceExpiryProblem(acceptExpires, today); if (pr) throw new Error(pr); }
    const severity = pickOne(fd, "severity", SEVERITIES, "Severity", "Moderate") as string;
    if (before && downgradeNeedsApproval(before.severity, severity)) assertRole(u, id, [...DOWNGRADE_ROLES], `lower the severity of a ${before.severity} item`);
    let closureRequested = false;
    if (editNeedsValidation({ beforeStatus: before?.status, beforeSeverity: before?.severity, status, severity })) {
      const was = before?.severity && before.severity !== severity && needsValidation(before.severity) && !needsValidation(severity) ? before.severity : severity;
      if (!s(fd, "closure_justification")) throw new Error(`Closing a ${was} item needs validation by the ISSM or SCA: fill in the closure justification (what was fixed and the evidence).`);
      vals[7] = before?.status ?? "Open";
      closureRequested = true;
    }
    const savedStatus = vals[7] as string;
    let poam = pid;
    if (pid) {
      run(`UPDATE poam_items SET control_id = ?, weakness = ?, description = ?, source = ?, severity = ?, likelihood = ?, impact = ?, status = ?, poc = ?, resources = ?, scheduled_completion = ?, remediation_plan = ?, risk_acceptance = ?,
           completed_at = CASE WHEN ? IN ('Completed','Closed') AND completed_at IS NULL THEN datetime('now') WHEN ? NOT IN ('Completed','Closed') THEN NULL ELSE completed_at END, updated_at = datetime('now') WHERE id = ? AND system_id = ?`, ...vals, savedStatus, savedStatus, pid, id);
    } else poam = Number(run("INSERT INTO poam_items(control_id, weakness, description, source, severity, likelihood, impact, status, poc, resources, scheduled_completion, remediation_plan, risk_acceptance, system_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", ...vals, id).lastInsertRowid);
    if (savedStatus !== "Risk Accepted") run("UPDATE poam_items SET accepted_by = NULL, accepted_at = NULL, acceptance_expires = NULL WHERE id = ? AND system_id = ? AND (acceptance_expires IS NOT NULL OR accepted_by IS NOT NULL)", poam, id);
    else if (renewAcceptance) run("UPDATE poam_items SET accepted_by = ?, accepted_at = datetime('now'), acceptance_expires = ? WHERE id = ? AND system_id = ?", u.id, acceptExpires, poam, id);
    audit(u, pid ? "Updated POA&M item" : "Created POA&M item", { system: id, entity: "poam", id: poam, details: { status: savedStatus, severity, ...(renewAcceptance ? { acceptance_expires: acceptExpires } : {}) } });
    if (closureRequested) {
      requestClosure(u, { id: poam, system_id: id, severity }, status, s(fd, "closure_justification"));
      teamsNotice("poam_closure", id, `POA&M item #${poam} closure is waiting for validation`, [["Requested by", u.display_name], ["Severity", severity]], `/systems/${id}/poam/${poam}`);
      return pid ? `Saved. Closing this ${severity} item now waits for validation by the ISSM or SCA (separation of duties, AC-5).` : `/systems/${id}/poam/${poam}`;
    }
    return pid ? "POA&M item saved." : `/systems/${id}/poam/${poam}`;
  });
}

export async function saveMilestone(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, EDITOR_ROLES, "edit milestones");
    const p = get("SELECT 1 AS x FROM poam_items WHERE id = ? AND system_id = ?", n(fd, "poam_id"), id);
    if (!p) throw new Error("POA&M item not found.");
    assertPoamEditable(n(fd, "poam_id"));
    if (s(fd, "op") === "add") {
      if (!s(fd, "description")) throw new Error("Describe the milestone.");
      run("INSERT INTO poam_milestones(poam_id, description, due_date) VALUES (?,?,?)", n(fd, "poam_id"), s(fd, "description").slice(0, 2000), optDate(fd, "due_date", "Due"));
    }
    else if (s(fd, "op") === "complete") run("UPDATE poam_milestones SET status = 'Complete', completed_at = datetime('now') WHERE id = ? AND poam_id = ?", n(fd, "milestone_id"), n(fd, "poam_id"));
    else if (s(fd, "op") === "delete") run("DELETE FROM poam_milestones WHERE id = ? AND poam_id = ?", n(fd, "milestone_id"), n(fd, "poam_id"));
    audit(u, `Milestone ${s(fd, "op")}`, { system: id, entity: "poam", id: n(fd, "poam_id") });
  });
}

/* ---------- Artifacts ---------- */

const ALLOWED_EXT = new Set([".pdf", ".docx", ".xlsx", ".pptx", ".csv", ".txt", ".json", ".xml", ".png", ".jpg", ".jpeg", ".zip", ".md", ".nessus", ".ckl", ".cklb", ".html"]);

type ArtifactMeta = { control_id: string | null; poam_id: number | null; assessment_id: number | null; evidence_request_id: number | null; title: string; category: string; expires_at: string | null };

/** Validate every file first, then store them all; returns the new artifact IDs. */
async function storeArtifacts(u: User, id: number, files: File[], meta: ArtifactMeta) {
  for (const f of files) {
    const ext = path.extname(f.name).toLowerCase();
    if (!ALLOWED_EXT.has(ext)) throw new Error(`File type ${ext || "(none)"} is not allowed.`);
    if (f.size > 50 * 1024 * 1024) throw new Error(`${f.name} is larger than 50 MB.`);
  }
  const ids: number[] = [];
  for (const f of files) {
    const ext = path.extname(f.name).toLowerCase();
    const buf = Buffer.from(await f.arrayBuffer());
    const sha = crypto.createHash("sha256").update(buf).digest("hex");
    const stored = `${id}-${crypto.randomUUID()}${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, stored), buf, { flag: "wx" });
    ids.push(Number(run("INSERT INTO artifacts(system_id, control_id, poam_id, assessment_id, evidence_request_id, title, category, filename, stored_name, mime, size, sha256, uploaded_by, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      id, meta.control_id, meta.poam_id, meta.assessment_id, meta.evidence_request_id, meta.title || f.name, meta.category || "Evidence", path.basename(f.name).slice(0, 200), stored, f.type || "application/octet-stream", f.size, sha, u.id, meta.expires_at).lastInsertRowid));
    audit(u, "Uploaded artifact", { system: id, entity: "artifact", details: { file: f.name, sha256: sha, control: meta.control_id, evidence_request: meta.evidence_request_id ?? undefined } });
  }
  return ids;
}

export async function uploadArtifact(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, [...EDITOR_ROLES, "SCA"], "upload artifacts");
    const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) throw new Error("Choose a file to upload.");
    if (n(fd, "poam_id") && !(await q.get("SELECT 1 AS x FROM poam_items WHERE id = ? AND system_id = ?", n(fd, "poam_id"), id))) throw new Error("POA&M item not found on this system.");
    if (n(fd, "assessment_id") && !get("SELECT 1 AS x FROM assessments WHERE id = ? AND system_id = ?", n(fd, "assessment_id"), id)) throw new Error("Assessment not found on this system.");
    await storeArtifacts(u, id, files, {
      control_id: s(fd, "control_id") ? cidFor(id, s(fd, "control_id")) : null, poam_id: n(fd, "poam_id") || null, assessment_id: n(fd, "assessment_id") || null,
      evidence_request_id: null, title: s(fd, "title"), category: pickOne(fd, "category", ARTIFACT_CATEGORIES, "Category", "Evidence"), expires_at: artifactReviewDate(opt(fd, "expires_at"), pickOne(fd, "category", ARTIFACT_CATEGORIES, "Category", "Evidence"), new Date().toISOString().slice(0, 10)),
    });
    return `${files.length} file(s) uploaded.`;
  });
}

export async function deleteArtifact(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["ISSM", "ISSO", "SO"], "delete artifacts");
    const a = get<{ stored_name: string; filename: string; sha256: string }>("SELECT * FROM artifacts WHERE id = ? AND system_id = ?", n(fd, "artifact_id"), id);
    if (!a) throw new Error("Artifact not found.");
    const held = fwDeletionBlocked(id, n(fd, "artifact_id"));
    if (held) throw new Error(held);
    // Keep the version chain whole: a deleted current version restores the one it replaced; a deleted older one is skipped over.
    const v = get<{ supersedes_id: number | null; superseded_at: string | null }>("SELECT supersedes_id, superseded_at FROM artifacts WHERE id = ?", n(fd, "artifact_id"))!;
    tx(() => {
      run("UPDATE artifacts SET supersedes_id = ? WHERE supersedes_id = ? AND system_id = ?", v.supersedes_id, n(fd, "artifact_id"), id);
      if (!v.superseded_at && v.supersedes_id) run("UPDATE artifacts SET superseded_at = NULL, superseded_by = NULL WHERE id = ?", v.supersedes_id);
      run("DELETE FROM artifacts WHERE id = ?", n(fd, "artifact_id"));
      run("UPDATE media_sanitization SET artifact_id = NULL WHERE artifact_id = ?", n(fd, "artifact_id"));
      run("UPDATE maintenance_records SET artifact_id = NULL WHERE artifact_id = ?", n(fd, "artifact_id"));
      run("UPDATE role_appointments SET artifact_id = NULL WHERE artifact_id = ?", n(fd, "artifact_id"));
      run("UPDATE directive_systems SET artifact_id = NULL WHERE artifact_id = ?", n(fd, "artifact_id"));
    });
    fs.rmSync(path.join(UPLOAD_DIR, path.basename(a.stored_name)), { force: true });
    audit(u, "Deleted artifact", { system: id, entity: "artifact", details: { file: a.filename, sha256: a.sha256 } });
    return v.superseded_at || !v.supersedes_id ? "Artifact deleted." : "Artifact deleted; the previous version is current again.";
  });
}

/* ---------- Authorize ---------- */

export async function recordDecision(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, ["AO"], "render an authorization decision");
    // A decision would overwrite the Decommissioned status and move the system back to Monitor.
    if (getSystem(id)!.disposed_at) throw new Error("This system is decommissioned, so it can't be authorized.");
    const decision = s(fd, "decision");
    if (!DECISIONS.includes(decision as never)) throw new Error("Choose a decision.");
    const w = activeWorkflow(id, "authorization");
    if (!w || stageRole(w) !== "AO") throw new Error("The authorization package must complete ISSM and SCA review before the AO decision (R-1).");
    assertReviewSeparation(u, w.id);
    const decided = optDate(fd, "decision_date", "Decision date") ?? todayIso(), ends = decision === "DATO" ? null : optDate(fd, "termination_date", "Termination date");
    if (decided > todayIso()) throw new Error("The decision date is in the future.");
    if (decision !== "DATO" && !ends) throw new Error("Set an authorization termination date.");
    if (ends && ends <= decided) throw new Error("The termination date must be after the decision date.");
    const risk = pickOne(fd, "risk_level", SEVERITIES, "Risk determination", "Moderate");
    if (decision === "ATO with Conditions" && !s(fd, "conditions")) throw new Error("List the conditions for this authorization.");
    let listed = 0, aid = 0;
    tx(() => {
      aid = Number(run("INSERT INTO authorizations(system_id, decision, risk_level, decision_date, termination_date, conditions, rationale, decided_by, workflow_id) VALUES (?,?,?,?,?,?,?,?,?)",
        id, decision, risk, decided, ends, s(fd, "conditions"), s(fd, "rationale"), u.id, w.id).lastInsertRowid);
      // Each line of the terms and conditions becomes a condition to track to closure (SP 800-37 Task R-4).
      if (decision !== "DATO" && s(fd, "conditions")) listed = conditionsFromDecision(u, id, aid, s(fd, "conditions"));
      run("UPDATE systems SET ato_status = ?, ato_date = ?, ato_expiration = ?, current_step = CASE WHEN ? = 'DATO' THEN current_step ELSE 'monitor' END WHERE id = ?",
        decision === "DATO" ? "Denied" : decision, decided, ends, decision, id);
      run("UPDATE workflows SET status = 'Approved', closed_at = datetime('now') WHERE id = ?", w.id);
      run("INSERT INTO workflow_events(workflow_id, stage, role, action, user_id, comment) VALUES (?,?,?,?,?,?)", w.id, w.stage, "AO", decision === "DATO" ? "Denied" : "Approved", u.id, `${decision}: ${s(fd, "rationale")}`);
      for (const t of ["R-1", "R-2", "R-3", "R-4"]) setTask(id, t, "Complete", u.id);
    });
    // Keep what was authorized, to list the changes since (CA-7, CM-4). The decision stands if this fails; the AO or
    // ISSM can record the baseline afterwards from the Changes since authorization page.
    let kept: { sha256: string } | null = null;
    try { kept = await takeBaseline(id, aid, u.id); } catch (e) { console.error("Authorization baseline not taken:", e instanceof Error ? e.message : e); }
    audit(u, "Authorization decision", { system: id, details: { decision, termination: s(fd, "termination_date"), risk: s(fd, "risk_level"), baseline: kept?.sha256 ?? null } });
    teamsNotice("ato_decision", id, `Authorization decision: ${decision}`, [["Decided by", u.display_name], ...(ends ? [["Terminates", ends] as [string, string]] : [])], `/systems/${id}/authorize`);
    return `Decision recorded: ${decision}.${kept ? "" : " The baseline of what was authorized could not be kept; record it under Changes since authorization."}${listed ? ` ${listed} condition(s) listed to track; set their due dates and owners under Conditions of authorization.` : ""}`;
  });
}

/** Record the baseline for a decision made before baselines were kept (it holds today's records, and says so). */
export async function recordAtoBaseline(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd);
    await recordBaselineNow(u, id);
    return "Baseline recorded. Changes from today on will be listed here.";
  });
}

/* ---------- Monitor ---------- */

/** Change control (CM-3, CM-4): each stage is its own step, checked by role and separation of duties. */
export async function changeAction(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd), cid = n(fd, "change_id"), op = s(fd, "op");
    const back = (msg: string, which = cid) => withParam(`/systems/${id}/monitor?change=${which}#change`, "ok", msg);
    if (op === "create") { const nid = createChange(u, id, { title: s(fd, "title"), description: s(fd, "description"), emergency: fd.get("emergency") === "on" }); teamsNotice("change_requested", id, `Change request #${nid} opened${fd.get("emergency") === "on" ? " (emergency)" : ""}`, [["Requested by", u.display_name]], `/systems/${id}/monitor?change=${nid}#change`, s(fd, "title")); return back("Change requested. Next: the security impact analysis.", nid); }
    if (op === "analyze") { analyzeChange(u, id, cid, { security_impact: s(fd, "security_impact"), analysis: s(fd, "analysis"), affected_controls: s(fd, "affected_controls"), reauth_required: fd.get("reauth_required") === "on" }); return back("Impact analysis recorded."); }
    if (op === "approve" || op === "reject") { const r = decideChange(u, id, cid, op === "approve", s(fd, "note")); return back(op === "approve" ? "Change approved." : r.backOut ? "Change rejected. It was already implemented as an emergency change, so back it out." : "Change rejected."); }
    if (op === "implement") { const q = implementChange(u, id, revFor(id), cid); return back(`Change implemented.${q ? ` ${q} control(s) queued for reassessment.` : ""}`); }
    if (op === "verify") { verifyChange(u, id, cid, s(fd, "note")); return back("Change verified."); }
    if (op === "scn") {
      saveScn(u, id, cid, { type: s(fd, "scn_type") as Scn["type"], explanation: s(fd, "scn_explanation"), reason: s(fd, "scn_reason"), customerImpact: s(fd, "scn_customer_impact"), relatedVulnerability: s(fd, "scn_vuln"),
        assessor: s(fd, "scn_assessor"), plan: s(fd, "scn_plan"), plannedStart: s(fd, "scn_start") || null, plannedCompletion: s(fd, "scn_end") || null, newRisks: s(fd, "scn_new_risks"), approver: s(fd, "scn_approver") });
      return back("Significant change evaluation saved.");
    }
    if (op === "scn_sent") { markScnSent(u, id, cid, s(fd, "notice") as ScnNotice, s(fd, "date") || null); return back(s(fd, "date") ? "Notice recorded as sent." : "Notice date cleared."); }
    throw new Error("Unknown action.");
  });
}

export async function disposeSystem(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SO", "AO"], "decommission the system");
    const sys = getSystem(id)!;
    // The form is hidden once decommissioned; a second submit (another tab, a resend) would move the recorded date.
    if (sys.disposed_at) throw new Error(`This system was already decommissioned on ${sys.disposed_at.slice(0, 10)}.`);
    if (s(fd, "confirm") !== sys.name) throw new Error("Type the system name exactly to confirm decommissioning.");
    run("UPDATE systems SET disposed_at = datetime('now'), lifecycle = 'Disposed', ato_status = 'Decommissioned' WHERE id = ? AND disposed_at IS NULL", id);
    setTask(id, "M-7", "Complete", u.id, s(fd, "notes"));
    audit(u, "Decommissioned system (M-7)", { system: id, details: { notes: s(fd, "notes") } });
  });
}

/* ---------- A.U.D.I.T. integration ---------- */

export async function importAuditStatus(fd: FormData) {
  moduleForm("audit");
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, [...EDITOR_ROLES, "SCA"], "import A.U.D.I.T. snapshots");
    const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) throw new Error("Choose one or more .audit-status.json files.");
    const pass = String(fd.get("passphrase") ?? "");
    const notes: string[] = [];
    for (const f of files) {
      const pkg = await parseAuditSnapshot(await f.text(), pass);
      const p = pkg.payload;
      const evals = evaluateSnapshot(p);
      const r = run(
        `INSERT INTO audit_imports(system_id, audit_system_id, audit_system_name, organization, generated_at, app_version, rule_set, sha256, encrypted, users_total, users_active, users_compliant, imported_by, payload)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(system_id, sha256) DO NOTHING`,
        id, p.system.id, p.system.name, p.organization, p.generatedAtUtc, p.applicationVersion, p.ruleSetVersion, pkg.contentSha256, pkg.encrypted ? 1 : 0,
        p.users.length, evals.filter((e) => !e.user.disabled).length, evals.filter((e) => e.compliant).length, u.id, JSON.stringify(p),
      );
      notes.push(r.changes ? `${p.organization} (${p.users.length} users)` : `${p.organization}: already imported`);
      audit(u, "Imported A.U.D.I.T. snapshot", { system: id, entity: "audit_snapshot", details: { file: f.name, organization: p.organization, audit_system: p.system.name, generated: p.generatedAtUtc, sha256: pkg.contentSha256, encrypted: pkg.encrypted } });
    }
    setTask(id, "M-2", "In Progress", u.id);
    return `Imported: ${notes.join("; ")}.`;
  });
}

export async function deleteAuditImport(fd: FormData) {
  moduleForm("audit");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["ISSM", "ISSO", "SO"], "remove A.U.D.I.T. snapshots");
    const r = get<{ organization: string; sha256: string }>("SELECT organization, sha256 FROM audit_imports WHERE id = ? AND system_id = ?", n(fd, "import_id"), id);
    if (!r) throw new Error("Snapshot not found.");
    run("DELETE FROM audit_imports WHERE id = ?", n(fd, "import_id"));
    audit(u, "Removed A.U.D.I.T. snapshot", { system: id, entity: "audit_snapshot", details: r });
    return `Snapshot from ${r.organization} removed.`;
  });
}

/** Record the latest A.U.D.I.T. snapshots as a continuous monitoring assessment (M-2) and optionally open POA&Ms. */
export async function auditToAssessment(fd: FormData) {
  moduleForm("audit");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SCA", "ISSM"], "record A.U.D.I.T. results as an assessment");
    const ev = auditEvidence(id);
    if (!ev.snaps.length) throw new Error("Import an A.U.D.I.T. snapshot first.");
    const selected = new Set(systemControls(id).filter((r) => r.included).map((r) => r.control_id));
    const threshold = Math.min(100, Math.max(0, n(fd, "threshold") || 100));
    const rev = revFor(id);
    const rows = controlEvidence(ev.evals).map((c) => ({ ...c, control: withRev(rev, c.control) })).filter((c) => selected.has(c.control) && c.applicable > 0);
    if (!rows.length) throw new Error("None of the A.U.D.I.T.-mapped controls (AC-2, AC-2(7), PS-6, PL-4, AT-2, AT-3, AT-4, PM-13) are selected for this system.");
    const aid = tx(() => {
      const a = Number(run("INSERT INTO assessments(system_id, name, kind, status, assessor_id, start_date, end_date, scope, methodology, control_ids, summary) VALUES (?,?,?,?,?,date('now'),date('now'),?,?,?,?)",
        id, `A.U.D.I.T. personnel evidence review ${new Date().toISOString().slice(0, 10)}`, "Continuous Monitoring", "In Progress", u.id,
        `Organizations: ${ev.snaps.map((x) => `${x.organization} (snapshot ${x.generated_at.slice(0, 10)})`).join(", ")}`,
        `Automated review of A.U.D.I.T. organization status snapshots (rule set ${ev.snaps[0].rule_set}). A control is Satisfied when at least ${threshold}% of applicable active users have current evidence.`,
        JSON.stringify(rows.map((r) => r.control)), "").lastInsertRowid);
      for (const c of rows) {
        const ok = (c.pct ?? 0) >= threshold;
        const gapSummary = c.gaps.slice(0, 25).map((g) => `${g.user.last}, ${g.user.first} (${(g as typeof g & { organization?: string }).organization ?? ""}): ${c.kinds.filter((k) => g.required.includes(k)).map((k) => `${g.status[k].label} ${g.status[k].status}${g.status[k].exception ? " (exception)" : ""}`).join(", ")}`).join("\n");
        run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding, severity, assessed_by) VALUES (?,?,?,?,?,?,?,?,?)",
          a, c.control, "", ok ? "Satisfied" : "Other Than Satisfied", "Examine",
          `A.U.D.I.T.: ${c.compliant}/${c.applicable} applicable active users current (${c.pct}%). ${c.rationale}`,
          ok ? "" : `${c.applicable - c.compliant} of ${c.applicable} users lack current ${c.kinds.join(" / ")} evidence.\n${gapSummary}${c.gaps.length > 25 ? `\n…and ${c.gaps.length - 25} more` : ""}`,
          ok ? null : (c.pct ?? 0) < 50 ? "High" : (c.pct ?? 0) < 90 ? "Moderate" : "Low", u.id);
      }
      return a;
    });
    audit(u, "Recorded A.U.D.I.T. snapshot as ConMon assessment", { system: id, entity: "assessment", id: aid, details: { controls: rows.length, threshold } });
    return `/systems/${id}/assess/${aid}?ok=${encodeURIComponent("A.U.D.I.T. results recorded. Review, then mark the assessment Complete to update control status.")}`;
  });
}

/* ---------- Zero Trust ---------- */

export async function ztPoams(fd: FormData) {
  moduleForm("zerotrust");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, [...EDITOR_ROLES, "SCA"], "create POA&M items");
    const level = s(fd, "level") === "Advanced" ? "Advanced" : "Target";
    const rows = systemControls(id);
    const R = ztReadiness(rows);
    const d = ztData();
    const sel = new Map(rows.map((r) => [r.control_id, r]));
    let made = 0;
    tx(() => {
      for (const a of d.acts.filter((x) => x.level === level || (level === "Advanced" && x.level === "Target"))) {
        const st = R.acts[a.id]?.st;
        if (st !== "N" && st !== "P") continue;
        const weak = `ZT ${a.level} activity ${a.id} ${a.name} not achieved (${a.pillar})`;
        if (get("SELECT 1 AS x FROM poam_items WHERE system_id = ? AND weakness = ? AND status IN ('Open','Ongoing')", id, weak)) continue;
        const gaps = a.controls.filter((c) => { const r = sel.get(withRev(revFor(id), toOscalId(c))); return !r || !["Implemented", "Alternative Implementation", "Not Applicable"].includes(r.inherited_status ?? r.impl_status) || r.assess_status === "Other Than Satisfied"; });
        run("INSERT INTO poam_items(system_id, weakness, description, source, severity, scheduled_completion, remediation_plan) VALUES (?,?,?,?,?,?,?)",
          id, weak, `Mapped controls not yet compliant: ${gaps.join(", ")}.\nZIG: ${a.zig} — ${a.zigAct}. Source: ${a.cite}.`, "Zero Trust Gap Analysis",
          a.level === "Target" ? "Moderate" : "Low", a.level === "Target" ? "2027-09-30" : null, `Implement and assess: ${gaps.join(", ")}`);
        made++;
      }
    });
    audit(u, "Created POA&M items from ZT gaps", { system: id, details: { level, created: made } });
    return `${made} ZT POA&M item(s) created.`;
  });
}

/* ---------- CAC / PIV ---------- */

export async function certLoginAction() {
  const p = await presentedCert();
  const cfg = pkiConfig();
  let dest = "/";
  if (!cfg.enabled) dest = "/login?err=" + encodeURIComponent("CAC/PIV sign-in is not enabled.");
  else if (!p) dest = "/login?err=" + encodeURIComponent("No certificate was presented. Insert your card, restart the browser if needed, and choose your authentication certificate when prompted.");
  else if (!p.valid) {
    audit(null, "CAC/PIV sign-in rejected", { details: { subject: p.id.subject, serial: p.id.serial, reason: p.error } });
    dest = "/login?err=" + encodeURIComponent(p.error!);
  } else {
    const u = userForCert(p.id);
    if (!u) {
      audit(null, "CAC/PIV sign-in for unregistered certificate", { details: { subject: p.id.subject, edipi: p.id.edipi, upn: p.id.upn } });
      dest = "/login?err=" + encodeURIComponent(`No account is linked to ${p.id.cn}${p.id.edipi ? ` (DoD ID ${p.id.edipi})` : ""}. Ask an administrator to create your account with this DoD ID or UPN.`);
    } else if (!u.active) dest = "/login?err=" + encodeURIComponent("This account is disabled.");
    else {
      run("UPDATE users SET cert_subject = ?, cert_fingerprint = ? WHERE id = ?", p.id.subject, p.id.fingerprint, u.id);
      await createSession(u.id, "CAC/PIV");
      audit(u, "Login (CAC/PIV)", { details: { subject: p.id.subject, issuer: p.id.issuer, serial: p.id.serial, banner: loginBanner().id } });
    }
  }
  redirect(dest);
}

export async function bindMyCert(fd: FormData) {
  await handle(fd, async (u) => {
    const p = await presentedCert();
    if (!p) throw new Error("No certificate was presented on this connection.");
    if (!p.valid) throw new Error(p.error);
    if (!p.id.edipi && !p.id.upn) throw new Error("This certificate has no DoD ID (EDIPI) or UPN to link.");
    const other = userForCert(p.id);
    if (other && other.id !== u.id) throw new Error("That certificate is already linked to another account.");
    run("UPDATE users SET cert_edipi = ?, cert_upn = ?, cert_subject = ?, cert_fingerprint = ?, cert_bound_at = datetime('now') WHERE id = ?", p.id.edipi, p.id.upn, p.id.subject, p.id.fingerprint, u.id);
    audit(u, "Linked CAC/PIV to account", { details: { subject: p.id.subject, edipi: p.id.edipi, upn: p.id.upn } });
    return "Your CAC/PIV is linked. You can now sign in with it.";
  });
}

export async function setUserCertIds(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const id = n(fd, "user_id"), edipi = s(fd, "cert_edipi") || null, upn = s(fd, "cert_upn").toLowerCase() || null;
    if (edipi && !/^\d{10}$/.test(edipi)) throw new Error("A DoD ID (EDIPI) is 10 digits.");
    if (upn && !/^[^\s@]+@[^\s@]+$/.test(upn)) throw new Error("UPN must look like 1234567890@mil or name@agency.gov.");
    if (edipi && get("SELECT 1 AS x FROM users WHERE cert_edipi = ? AND id <> ?", edipi, id)) throw new Error("That DoD ID is already linked to another account.");
    if (upn && get("SELECT 1 AS x FROM users WHERE cert_upn = ? COLLATE NOCASE AND id <> ?", upn, id)) throw new Error("That UPN is already linked to another account.");
    run("UPDATE users SET cert_edipi = ?, cert_upn = ?, cert_bound_at = CASE WHEN ? IS NULL AND ? IS NULL THEN NULL ELSE datetime('now') END, cert_subject = CASE WHEN ? IS NULL AND ? IS NULL THEN NULL ELSE cert_subject END WHERE id = ?", edipi, upn, edipi, upn, edipi, upn, id);
    audit(a, "Set CAC/PIV identifiers", { entity: "user", id, details: { edipi, upn } });
  });
}

export async function savePkiSettings(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const on = s(fd, "cert_login") === "on", req = !!fd.get("cert_required"), rev = s(fd, "cert_revocation") === "off" ? "off" : "require";
    if (on && transport() === "none") throw new Error("No certificate transport is configured. Start the app with the TLS front (RMF_TLS_CERT/RMF_TLS_KEY) or set RMF_CLIENT_CERT_HEADER behind a TLS proxy. See README → CAC/PIV.");
    if (on && !trustStore().cas.length) throw new Error("Import the DoD (or agency) root and intermediate CA certificates first.");
    setSetting("cert_login", on ? "on" : "off");
    setSetting("cert_required", req ? "1" : "0");
    setSetting("cert_revocation", rev);
    setSetting("crl_urls", s(fd, "crl_urls"));
    const auto = !!fd.get("crl_auto");
    setSetting("crl_auto", auto ? "1" : "");
    audit(a, "Updated CAC/PIV settings", { details: { enabled: on, required: req, revocation: rev, crl_auto: auto } });
    return "CAC/PIV settings saved.";
  });
}

export async function pkiFiles(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const op = s(fd, "op");
    if (op === "remove-ca") { removeTrust(s(fd, "fingerprint")); audit(a, "Removed trusted CA", { details: { fingerprint: s(fd, "fingerprint") } }); return "CA removed."; }
    if (op === "refresh-crls") { const r = await refreshCrls(); audit(a, "Refreshed CRLs", { details: r }); return r.join("; ") || "No CRL distribution points found."; }
    const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) throw new Error("Choose a file.");
    const notes: string[] = [];
    for (const f of files) {
      if (f.size > 50 * 1024 * 1024) throw new Error(`${f.name} is larger than 50 MB.`);
      const buf = Buffer.from(await f.arrayBuffer());
      if (op === "ca") { const r = importTrust(f.name, buf); notes.push(`${f.name}: ${r.imported} CA certificate(s)${r.skipped ? `, ${r.skipped} non-CA skipped` : ""}`); }
      else { const r = importCrl(f.name, buf); notes.push(`${r.file}: ${r.revoked} revoked, next update ${r.nextUpdate?.toISOString().slice(0, 10) ?? "n/a"}`); }
    }
    audit(a, op === "ca" ? "Imported trusted CAs" : "Imported CRLs", { details: notes });
    return notes.join("; ");
  });
}

/* ---------- DISA STIG checklists ---------- */

export async function importStigs(fd: FormData) {
  moduleForm("stigs");
  await handle(fd, async (u) => {
    const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    const up = await Promise.all(files.map(async (f) => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) })));
    return importStigUploads(u, sysId(fd), up, !!fd.get("link_components")).message;
  });
}

export async function deleteChecklist(fd: FormData) {
  moduleForm("stigs");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["ISSM", "ISSO", "SO"], "delete STIG checklists");
    const c = get<{ host_name: string; stig_id: string; target: string; superseded: number }>("SELECT host_name, stig_id, target, superseded FROM stig_checklists WHERE id = ? AND system_id = ?", n(fd, "checklist_id"), id);
    if (!c) throw new Error("Checklist not found.");
    tx(() => {
      run("DELETE FROM stig_checklists WHERE id = ?", n(fd, "checklist_id"));
      // Restore the previous import for that host, STIG and (web or database) target, if any.
      if (!c.superseded) run("UPDATE stig_checklists SET superseded = 0 WHERE id = (SELECT id FROM stig_checklists WHERE system_id = ? AND lower(host_name) = lower(?) AND stig_id = ? AND target = ? ORDER BY imported_at DESC, id DESC LIMIT 1)", id, c.host_name, c.stig_id, c.target);
    });
    audit(u, "Deleted STIG checklist", { system: id, entity: "stig", details: c });
  });
}

const CAT_SEVERITY: Record<string, string> = { high: "High", medium: "Moderate", low: "Low" };

export async function stigPoams(fd: FormData) {
  moduleForm("stigs");
  await handle(fd, (u) => {
    const r = stigPoamsFor(u, sysId(fd), s(fd, "min") || "low");
    return `${r.made} POA&M item(s) created, ${r.updated} existing item(s) refreshed (one per STIG rule, hosts listed).`;
  });
}

export async function stigToAssessment(fd: FormData) {
  moduleForm("stigs");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SCA", "ISSM"], "record STIG results as an assessment");
    const rev = revFor(id);
    const selected = new Set(systemControls(id).filter((r) => r.included).map((r) => r.control_id));
    const rows = stigControlResults(id).map((r) => ({ ...r, cid: withRev(rev, r.control) })).filter((r) => r.result && selected.has(r.cid));
    if (!rows.length) throw new Error("No selected control has reviewed STIG results yet (controls with only Not Reviewed findings are skipped).");
    const sum = stigSummary(id);
    const aid = tx(() => {
      const a = Number(run("INSERT INTO assessments(system_id, name, kind, status, assessor_id, start_date, end_date, scope, methodology, control_ids) VALUES (?,?,?,?,?,date('now'),date('now'),?,?,?)",
        id, `STIG compliance review ${new Date().toISOString().slice(0, 10)}`, "Continuous Monitoring", "In Progress", u.id,
        `${sum.checklists} current checklist(s) on ${sum.hosts} host(s).`,
        "Automated roll-up of DISA STIG checklist results to SP 800-53 controls through the DISA CCI list. A control is Other Than Satisfied when any mapped STIG rule is Open.",
        JSON.stringify(rows.map((r) => r.cid))).lastInsertRowid);
      for (const r of rows) {
        const lines = r.open.slice(0, 25).map((o) => `${catOf(o.severity)} ${o.f.vuln_id} ${o.f.rule_title} (${o.f.host_name})`);
        const ots = r.result === "Other Than Satisfied";
        run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding, severity, assessed_by) VALUES (?,?,?,?,?,?,?,?,?)",
          a, r.cid, "", r.result!, "Test", `STIG checklists: ${r.total} mapped rule result(s), ${r.open.length} open, ${r.notReviewed} not reviewed.`,
          ots ? `${r.open.length} open STIG finding(s):\n${lines.join("\n")}${r.open.length > 25 ? `\n…and ${r.open.length - 25} more` : ""}` : "",
          ots ? (r.cat1 ? "High" : r.open.some((o) => o.severity === "medium") ? "Moderate" : "Low") : null, u.id);
      }
      return a;
    });
    audit(u, "Recorded STIG results as assessment", { system: id, entity: "assessment", id: aid, details: { controls: rows.length } });
    return `/systems/${id}/assess/${aid}?ok=${encodeURIComponent("STIG results recorded. Review, then mark the assessment Complete to update control status.")}`;
  });
}


/* ---------- ACAS / Nessus vulnerability scans ---------- */

const SCAN_SOURCE = SCAN_POAM_SOURCE;

export async function importScans(fd: FormData) {
  moduleForm("scans");
  await handle(fd, async (u) => {
    const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    const up = await Promise.all(files.map(async (f) => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) })));
    return importScanUploads(u, sysId(fd), up, !!fd.get("link_components")).message;
  });
}

export async function deleteScanImport(fd: FormData) {
  moduleForm("scans");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["ISSM", "ISSO", "SO"], "delete scans");
    const imp = get<{ id: number; filename: string }>("SELECT id, filename FROM scan_imports WHERE id = ? AND system_id = ?", n(fd, "import_id"), id);
    if (!imp) throw new Error("Scan not found.");
    tx(() => {
      const keys = all<{ host_key: string }>("SELECT host_key FROM scan_hosts WHERE import_id = ? AND superseded = 0", imp.id).map((h) => h.host_key);
      run("DELETE FROM scan_imports WHERE id = ?", imp.id);
      // Restore each host's previous scan, if any.
      for (const k of keys) run("UPDATE scan_hosts SET superseded = 0 WHERE id = (SELECT id FROM scan_hosts WHERE system_id = ? AND host_key = ? ORDER BY scan_end DESC, id DESC LIMIT 1)", id, k);
    });
    audit(u, "Deleted vulnerability scan", { system: id, entity: "scan", details: imp });
  });
}

export async function scanPoams(fd: FormData) {
  moduleForm("scans");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, [...EDITOR_ROLES, "SCA"], "create POA&M items");
    const minSev = s(fd, "min") || "low";
    const rank: Record<string, number> = { high: 3, medium: 2, low: 1 };
    const groups = vulnsByPlugin(id).filter((g) => rank[g.cat] >= rank[minSev]);
    const rev = revFor(id);
    let made = 0, updated = 0;
    tx(() => {
      for (const g of groups) {
        const weak = `${catOf(g.cat)} Plugin ${g.plugin_id}: ${g.plugin_name}`.slice(0, 300);
        const desc = [
          `Source: ${SCAN_SOURCE} (${SEVERITY_NAME[g.severity]}${g.cvss3 != null ? `, CVSS v3 ${g.cvss3}` : ""}${g.exploit ? ", exploit available" : ""})`,
          `Affected hosts (${g.hosts.length}): ${g.hosts.join(", ")}`,
          `First detected: ${g.first_seen.slice(0, 10)}`,
          g.iavm.length ? `IAVM: ${g.iavm.join(", ")}` : "", g.cves.length ? `CVEs: ${g.cves.slice(0, 60).join(", ")}${g.cves.length > 60 ? ` (+${g.cves.length - 60})` : ""}` : "",
          g.kev.length ? `CISA KEV (BOD 22-01): ${g.kev.map((k) => `${k.cve} due ${k.due}${k.ransomware ? ", known ransomware use" : ""}`).join("; ")}. Required action: ${g.kev[0].action || "apply the vendor fix"}` : "",
          g.synopsis ? `Synopsis: ${g.synopsis}` : "",
        ].filter(Boolean).join("\n");
        const existing = get<{ id: number }>("SELECT id FROM poam_items WHERE system_id = ? AND source = ? AND weakness LIKE ? AND status IN ('Open','Ongoing')", id, SCAN_SOURCE, `% Plugin ${g.plugin_id}:%`);
        // A KEV due date (which may arrive with a later catalog import) can only pull the scheduled completion in.
        if (existing) { run("UPDATE poam_items SET description = ?, scheduled_completion = CASE WHEN ? AND (scheduled_completion IS NULL OR scheduled_completion > ?) THEN ? ELSE scheduled_completion END, updated_at = datetime('now') WHERE id = ?", desc, g.dueBasis.startsWith("CISA KEV") ? 1 : 0, g.due, g.due, existing.id); updated++; continue; }
        run("INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, scheduled_completion, remediation_plan) VALUES (?,?,?,?,?,?,?,?)",
          id, withRev(rev, "si-2"), weak, desc, SCAN_SOURCE, CAT_SEVERITY[g.cat] ?? "Moderate", g.due, g.solution.slice(0, 4000) || "Apply the vendor fix.");
        made++;
      }
    });
    audit(u, "Created POA&M items from scan findings", { system: id, details: { created: made, updated, min: minSev } });
    return `${made} POA&M item(s) created, ${updated} existing item(s) refreshed (one per plugin, hosts listed, due ${catDaysText()} from first detection, or earlier IAVM or CISA KEV dates).`;
  });
}

/** The scan remediation windows in words, from the organization's timelines. */
const catDaysText = () => { const d = catDays(remediationTimelines()); return `${d.high}/${d.medium}/${d.low} days for CAT I/II/III`; };

/** Complete scan-sourced POA&M items whose plugin is gone from the current scan of every affected host. */
export async function scanClosePoams(fd: FormData) {
  moduleForm("scans");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["ISSM", "ISSO", "SO"], "close POA&M items");
    const items = all<{ id: number; weakness: string; description: string; severity: string }>("SELECT id, weakness, description, severity FROM poam_items WHERE system_id = ? AND source = ? AND status IN ('Open','Ongoing')", id, SCAN_SOURCE);
    const hosts = new Map(scanHosts(id).map((h) => [h.host_key, h]));
    const open = new Set(currentVulns(id).map((v) => `${v.host_key}|${v.plugin_id}`));
    const today = new Date().toISOString().slice(0, 10);
    const closed: number[] = [], skipped: string[] = [], requested: number[] = [];
    tx(() => {
      for (const it of items) {
        const pid = Number(it.weakness.match(PLUGIN_RE)?.[1]);
        const listed = it.description.match(/^Affected hosts \(\d+\): (.*)$/m)?.[1].split(", ").filter(Boolean) ?? [];
        if (!pid || !listed.length) continue;
        if (listed.some((h) => open.has(`${h}|${pid}`))) continue;
        const missing = listed.filter((h) => !hosts.has(h));
        if (missing.length) { skipped.push(`#${it.id} (${missing.join(", ")} not in current scans)`); continue; }
        const evidence = `Verified closed ${today}: plugin ${pid} not detected in the current scan of ${listed.join(", ")}.`;
        if (needsValidation(it.severity)) {
          // Separation of duties (AC-5): the rescan result becomes a closure request for the ISSM or SCA to validate.
          if (!get("SELECT 1 AS x FROM poam_closures WHERE poam_id = ? AND status = 'Pending'", it.id)) { requestClosure(u, { id: it.id, system_id: id, severity: it.severity }, "Completed", evidence); requested.push(it.id); }
          continue;
        }
        run("UPDATE poam_items SET status = 'Completed', completed_at = datetime('now'), updated_at = datetime('now'), description = description || ? WHERE id = ?", `\n${evidence}`, it.id);
        closed.push(it.id);
      }
    });
    audit(u, "Closed POA&M items resolved by rescans", { system: id, details: { closed, requested, skipped } });
    return `${closed.length} POA&M item(s) marked Completed${requested.length ? `; ${requested.length} item(s) sent to the ISSM or SCA for closure validation` : ""}${skipped.length ? `; ${skipped.length} left open because a host has no current scan: ${skipped.slice(0, 5).join("; ")}` : ""}.`;
  });
}

export async function scanToAssessment(fd: FormData) {
  moduleForm("scans");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SCA", "ISSM"], "record scan results as an assessment");
    const rev = revFor(id);
    const selected = new Set(systemControls(id).filter((r) => r.included).map((r) => r.control_id));
    const rows = scanResults(id).map((r) => ({ ...r, cid: withRev(rev, r.control) })).filter((r) => selected.has(r.cid));
    if (!rows.length) throw new Error("No scan results yet, or RA-5, RA-5(5) and SI-2 are not selected for this system.");
    const sum = scanSummary(id);
    const aid = tx(() => {
      const a = Number(run("INSERT INTO assessments(system_id, name, kind, status, assessor_id, start_date, end_date, scope, methodology, control_ids) VALUES (?,?,?,?,?,date('now'),date('now'),?,?,?)",
        id, `Vulnerability scan review ${new Date().toISOString().slice(0, 10)}`, "Continuous Monitoring", "In Progress", u.id,
        `${sum.hosts} host(s) in current ACAS/Nessus results (${sum.credentialed} credentialed); scans from ${sum.oldest?.slice(0, 10) ?? "?"} to ${sum.newest?.slice(0, 10) ?? "?"}.`,
        `Automated review of ACAS/Nessus results. RA-5: every host scanned within ${SCAN_MAX_AGE_DAYS} days with credentials. RA-5(5): credentialed scanning. SI-2: no vulnerability open past its remediation window (${catDaysText()} from first detection).`,
        JSON.stringify(rows.map((r) => r.cid))).lastInsertRowid);
      for (const r of rows) run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding, severity, assessed_by) VALUES (?,?,?,?,?,?,?,?,?)",
        a, r.cid, "", r.result, "Test", r.evidence, r.finding, r.severity, u.id);
      return a;
    });
    audit(u, "Recorded scan results as assessment", { system: id, entity: "assessment", id: aid, details: { controls: rows.length } });
    return `/systems/${id}/assess/${aid}?ok=${encodeURIComponent("Scan results recorded. Review, then mark the assessment Complete to update control status.")}`;
  });
}

export async function installCci(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose U_CCI_List.xml.");
    const r = installCciList(await f.text());
    audit(a, "Installed CCI list", { details: r });
    return `CCI list ${r.version} installed (${r.count} CCIs). Re-import checklists to remap existing findings.`;
  });
}

/* ---------- PPSM (ports, protocols and services) ---------- */

const PPS_TEXT = ["service", "boundary", "remote", "hosts", "purpose", "data_type", "classification", "registration"] as const;

function ppsFromForm(fd: FormData): PpsDraft[] {
  const protocol = normProtocol(s(fd, "protocol"));
  if (!protocol) throw new Error("Choose a protocol.");
  const direction = isOneOf(DIRECTIONS, s(fd, "direction")) ? s(fd, "direction") : "Inbound";
  const status = isOneOf(PPS_STATUSES, s(fd, "status")) ? s(fd, "status") : "Registered";
  const cal = isOneOf(CAL, s(fd, "cal")) ? s(fd, "cal") : "Not checked";
  const text = Object.fromEntries(PPS_TEXT.map((k) => [k, s(fd, k).slice(0, k === "purpose" ? 4000 : 2000)])) as Record<(typeof PPS_TEXT)[number], string>;
  if (!text.purpose) throw new Error("Give the purpose or justification. PPSM registration needs one.");
  const ranges: [number, number][] = hasPorts(protocol) ? parsePorts(s(fd, "ports")) : [[0, 0]];
  return ranges.map(([lo, hi]) => ({ ...text, classification: text.classification || "Unclassified", port_low: lo, port_high: hi, protocol, direction, status, cal, source: "Manual" }));
}

function insertPps(systemId: number, e: PpsDraft, userId: number) {
  return Number(run(`INSERT INTO ppsm_entries(system_id, port_low, port_high, protocol, service, direction, boundary, remote, hosts, purpose, data_type, classification, cal, registration, status, source, updated_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, systemId, e.port_low, e.port_high, e.protocol, e.service, e.direction, e.boundary, e.remote, e.hosts, e.purpose, e.data_type, e.classification, e.cal, e.registration, e.status, e.source, userId).lastInsertRowid);
}

export async function savePps(fd: FormData) {
  moduleForm("ppsm");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the PPSM registry");
    const entries = ppsFromForm(fd);
    const eid = n(fd, "entry_id");
    if (eid) {
      if (entries.length !== 1) throw new Error("When editing, enter one port or range. Add other ports as new entries.");
      const e = entries[0];
      const r = run(`UPDATE ppsm_entries SET port_low = ?, port_high = ?, protocol = ?, service = ?, direction = ?, boundary = ?, remote = ?, hosts = ?, purpose = ?, data_type = ?, classification = ?, cal = ?, registration = ?, status = ?, updated_by = ?, updated_at = datetime('now')
        WHERE id = ? AND system_id = ?`, e.port_low, e.port_high, e.protocol, e.service, e.direction, e.boundary, e.remote, e.hosts, e.purpose, e.data_type, e.classification, e.cal, e.registration, e.status, u.id, eid, id);
      if (!r.changes) throw new Error("Entry not found.");
      audit(u, "Updated PPSM entry", { system: id, entity: "ppsm", id: eid, details: { protocol: e.protocol, ports: portText(e), status: e.status, cal: e.cal } });
      return withParam(`/systems/${id}/ppsm`, "ok", "PPSM entry saved.");
    }
    const ids = tx(() => entries.map((e) => insertPps(id, e, u.id)));
    startTask(id, "I-1", u.id);
    audit(u, "Added PPSM entries", { system: id, entity: "ppsm", details: { ids, protocol: entries[0].protocol, ports: entries.map(portText) } });
    return `${ids.length} PPSM entr${ids.length === 1 ? "y" : "ies"} added.`;
  });
}

export async function deletePps(fd: FormData) {
  moduleForm("ppsm");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the PPSM registry");
    const e = get<PpsEntry>("SELECT * FROM ppsm_entries WHERE id = ? AND system_id = ?", n(fd, "entry_id"), id);
    if (!e) throw new Error("Entry not found.");
    run("DELETE FROM ppsm_entries WHERE id = ?", e.id);
    audit(u, "Deleted PPSM entry", { system: id, entity: "ppsm", id: e.id, details: { protocol: e.protocol, ports: portText(e), service: e.service } });
    return "PPSM entry deleted. To keep a record that a service was retired, set its status to Removed instead.";
  });
}

export async function importPpsCsv(fd: FormData) {
  moduleForm("ppsm");
  await handle(fd, async (u) => {
    const id = sysId(fd); editor(u, id, "import a PPSM registry");
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
    if (f.size > 10 * 1024 * 1024) throw new Error("The file is larger than 10 MB.");
    const { entries, errors } = ppsFromRows(readTable(f.name, Buffer.from(await f.arrayBuffer()), hasColumns(/port/i, /protocol/i)).rows);
    if (!entries.length) throw new Error(errors[0] ?? "No entries found.");
    const replace = !!fd.get("replace");
    const key = (e: Pick<PpsEntry, "protocol" | "port_low" | "port_high" | "direction" | "hosts">) => `${e.protocol}|${e.port_low}|${e.port_high}|${e.direction}|${e.hosts.toLowerCase()}`;
    let added = 0, skipped = 0, removed = 0;
    tx(() => {
      if (replace) removed = Number(run("DELETE FROM ppsm_entries WHERE system_id = ?", id).changes);
      const have = new Set(all<PpsEntry>("SELECT * FROM ppsm_entries WHERE system_id = ?", id).map(key));
      for (const e of entries) {
        if (have.has(key(e))) { skipped++; continue; }
        have.add(key(e)); insertPps(id, e, u.id); added++;
      }
    });
    startTask(id, "I-1", u.id);
    audit(u, "Imported PPSM registry", { system: id, entity: "ppsm", details: { file: f.name, added, skipped, removed, errors: errors.slice(0, 20) } });
    return `${added} PPSM entr${added === 1 ? "y" : "ies"} imported${skipped ? `, ${skipped} already registered` : ""}${removed ? `, ${removed} earlier entries replaced` : ""}${errors.length ? `. ${errors.length} row(s) skipped: ${errors.slice(0, 3).join(" ").replace(/\.$/, "")}` : ""}.`;
  });
}

/** Add ports seen listening in current scans, but not registered, as Pending review entries for the ISSO to justify or close. */
export async function ppsFromScans(fd: FormData) {
  moduleForm("ppsm");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the PPSM registry");
    const { cmp, summary } = ppsmPicture(id);
    if (!summary.scanned) throw new Error("No current scans with port data. Import ACAS/Nessus scans first. Scans imported before PPSM support carry no port data; import them again.");
    const only = s(fd, "only");
    const list = only ? cmp.undeclared.filter((o) => `${o.protocol}/${o.port}` === only) : cmp.undeclared;
    if (!list.length) throw new Error("No unregistered listening ports.");
    const ids = tx(() => list.map((o) => insertPps(id, {
      port_low: o.port, port_high: o.port, protocol: o.protocol, service: o.service, direction: "Inbound", boundary: "", remote: "", hosts: o.hosts.join(", "),
      purpose: `Seen listening in ACAS/Nessus scans on ${o.hosts.length} host(s). Justify and register, or disable the service.`, data_type: "", classification: "Unclassified", cal: "Not checked", registration: "",
      status: "Pending review", source: "ACAS scan",
    }, u.id)));
    audit(u, "Added scanned ports to PPSM registry", { system: id, entity: "ppsm", details: { ids, ports: list.map((o) => `${o.protocol}/${o.port}`) } });
    return `${ids.length} port(s) added as Pending review. Fill in purpose, boundary and CAL, then set each to Registered, or disable the service and delete the entry.`;
  });
}

export async function ppsmToAssessment(fd: FormData) {
  moduleForm("ppsm");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SCA", "ISSM"], "record PPSM results as an assessment");
    const cid = withRev(revFor(id), "cm-7");
    if (!systemControls(id).some((r) => r.included && r.control_id === cid)) throw new Error("CM-7 is not selected for this system.");
    const [r] = ppsmResults(id);
    if (!r) throw new Error("Nothing to assess yet: add PPSM entries or import scans.");
    const aid = tx(() => {
      const a = Number(run("INSERT INTO assessments(system_id, name, kind, status, assessor_id, start_date, end_date, scope, methodology, control_ids) VALUES (?,?,?,?,?,date('now'),date('now'),?,?,?)",
        id, `PPSM review ${new Date().toISOString().slice(0, 10)}`, "Continuous Monitoring", "In Progress", u.id,
        "Ports, protocols and services registered for the system, compared with services seen listening in current ACAS/Nessus scans.",
        "Automated review. CM-7 is Satisfied when every listening port is covered by a registered entry, no entry in use is banned by the PPSM CAL (Red), and no entry is pending review.",
        JSON.stringify([cid])).lastInsertRowid);
      run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding, severity, assessed_by) VALUES (?,?,?,?,?,?,?,?,?)",
        a, cid, "", r.result, "Examine, Test", r.evidence, r.finding, r.severity, u.id);
      return a;
    });
    audit(u, "Recorded PPSM results as assessment", { system: id, entity: "assessment", id: aid });
    return `/systems/${id}/assess/${aid}?ok=${encodeURIComponent("PPSM results recorded. Review, then mark the assessment Complete to update control status.")}`;
  });
}

/* ---------- Hardware / software inventory (CM-8, SA-22) ---------- */

const INV_FIELDS = ["name", "kind", "vendor", "version", "location", "ip_or_fqdn", "notes", "component_type", "model", "serial", "os", "approval_status", "approval_date", "eol_date", "extended_eol_date", "eol_source", "support_note", "software_type", "license", "public_facing", "virtual_asset", "critical_asset", "source"] as const;

function insertComponent(systemId: number, c: ComponentDraft) {
  return Number(run(`INSERT INTO components(system_id, ${INV_FIELDS.join(", ")}, updated_at) VALUES (?, ${INV_FIELDS.map(() => "?").join(",")}, datetime('now'))`,
    systemId, ...INV_FIELDS.map((k) => c[k])).lastInsertRowid);
}

function componentFromForm(fd: FormData, prev?: Component): ComponentDraft {
  const name = s(fd, "name").slice(0, 300);
  if (!name) throw new Error("Give the component a name.");
  const kind = isOneOf(INV_KINDS, s(fd, "kind")) ? s(fd, "kind") : "Hardware";
  const date = (k: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error(`${k.replace(/_/g, " ")}: enter a date.`); } };
  const eol = date("eol_date");
  const ext = date("extended_eol_date");
  if (eol && ext && ext < eol) throw new Error("Extended support must end after the end-of-support date.");
  const t = (k: string, max = 300) => s(fd, k).slice(0, max);
  return {
    name, kind, vendor: t("vendor", 200), version: t("version", 100), location: t("location"), ip_or_fqdn: t("ip_or_fqdn"), notes: t("notes", 4000),
    component_type: kind === "Hardware" ? t("component_type", 100) : "", model: t("model", 200), serial: t("serial", 200), os: kind === "Hardware" ? t("os") : "",
    approval_status: t("approval_status", 100), approval_date: date("approval_date"), eol_date: eol, extended_eol_date: ext,
    eol_source: eol ? (prev && prev.eol_date === eol ? prev.eol_source : "Entered") : "", support_note: t("support_note", 2000),
    software_type: kind === "Software" ? t("software_type", 100) : "", license: t("license"),
    public_facing: fd.get("public_facing") ? 1 : 0, virtual_asset: fd.get("virtual_asset") ? 1 : 0, critical_asset: fd.get("critical_asset") ? 1 : 0,
    source: prev?.source ?? "Manual",
  };
}

export async function saveInventoryItem(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the inventory");
    const cid = n(fd, "component_id");
    const prev = cid ? get<Component>("SELECT * FROM components WHERE id = ? AND system_id = ?", cid, id) : undefined;
    if (cid && !prev) throw new Error("Component not found.");
    const c = componentFromForm(fd, prev);
    if (prev) {
      run(`UPDATE components SET ${INV_FIELDS.map((k) => `${k} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...INV_FIELDS.map((k) => c[k]), prev.id);
      integRecomputeSystem(id);
      audit(u, "Updated component", { system: id, entity: "component", id: prev.id, details: { name: c.name, eol_date: c.eol_date } });
      return withParam(`/systems/${id}/inventory`, "ok", `${c.name} saved.`);
    }
    const nid = insertComponent(id, c);
    startTask(id, "P-10", u.id);
    integRecomputeSystem(id);
    audit(u, "Added component", { system: id, entity: "component", id: nid, details: { name: c.name, kind: c.kind } });
    return `${c.name} added.`;
  });
}

export async function importInventoryCsv(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, async (u) => {
    const id = sysId(fd); editor(u, id, "import an inventory");
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
    if (f.size > 20 * 1024 * 1024) throw new Error("The file is larger than 20 MB.");
    const { comps, errors } = inventoryFromRows(readTable(f.name, Buffer.from(await f.arrayBuffer()), hasColumns(/^(asset name|hostname|host name|device name|name|software name|product)/i)).rows);
    if (!comps.length) throw new Error(errors[0] ?? "No components found.");
    // A row matching an existing component (hardware by name; software by vendor, name and version) is skipped, so re-importing is safe.
    const key = (c: Pick<Component, "kind" | "name" | "version" | "vendor">) => `${c.kind}|${c.name.toLowerCase()}|${c.kind === "Software" ? `${c.vendor.toLowerCase()}|${c.version.toLowerCase()}` : ""}`;
    let added = 0, skipped = 0;
    tx(() => {
      const have = new Set(all<Component>("SELECT * FROM components WHERE system_id = ?", id).map(key));
      for (const c of comps) { if (have.has(key(c))) { skipped++; continue; } have.add(key(c)); insertComponent(id, c); added++; }
    });
    startTask(id, "P-10", u.id);
    integRecomputeSystem(id);
    audit(u, "Imported inventory", { system: id, entity: "component", details: { file: f.name, added, skipped, errors: errors.slice(0, 20) } });
    return `${added} component(s) imported${skipped ? `, ${skipped} already in the inventory` : ""}${errors.length ? `. ${errors.length} row(s) skipped: ${errors.slice(0, 3).join(" ").replace(/\.$/, "")}` : ""}.`;
  });
}

/** Add scanned hosts that are not in the inventory as Hardware, with OS and reference end-of-support date. */
export async function inventoryFromScans(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the inventory");
    const { unmanaged } = inventoryPicture(id);
    if (!unmanaged.length) throw new Error("Every host seen by scans and security tools is already in the inventory.");
    const ids = tx(() => unmanaged.map((h) => {
      const ref = h.os ? eolLookup({ os: h.os, vendor: "", name: "", version: "" }) : null;
      const cid = insertComponent(id, {
        name: h.fqdn || h.netbios || h.name || h.ip, kind: "Hardware", vendor: "", version: "", location: "", ip_or_fqdn: h.fqdn && h.ip ? h.ip : h.fqdn || h.ip, notes: `Added from ${h.via.join(", ")} results.`,
        component_type: "", model: "", serial: "", os: h.os.slice(0, 300), approval_status: "", approval_date: null, eol_date: ref?.eol ?? null, extended_eol_date: null,
        eol_source: ref ? `Built-in reference (${ref.product})` : "", support_note: "", software_type: "", license: "", public_facing: 0, virtual_asset: 0, critical_asset: 0, source: h.via.includes("ACAS scans") ? "ACAS scan" : "Security tool",
      });
      run("UPDATE scan_hosts SET component_id = ? WHERE system_id = ? AND host_key = ? AND component_id IS NULL", cid, id, h.key);
      return cid;
    }));
    startTask(id, "P-10", u.id);
    integRecomputeSystem(id);
    audit(u, "Added hosts seen by tools to inventory", { system: id, entity: "component", details: { ids, hosts: unmanaged.map((h) => h.key) } });
    return `${ids.length} host(s) added to the inventory as Hardware. Fill in manufacturer, model, serial number and location.`;
  });
}

/** Fill blank end-of-support dates from the built-in reference table. Dates already entered are never changed. */
export async function applyEolReference(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the inventory");
    const { suggest } = inventoryPicture(id);
    if (!suggest.size) throw new Error("No components without a date match the reference table.");
    tx(() => { for (const [cid, r] of suggest) run("UPDATE components SET eol_date = ?, eol_source = ?, updated_at = datetime('now') WHERE id = ? AND eol_date IS NULL", r.eol, `Built-in reference (${r.product})`, cid); });
    audit(u, "Applied end-of-support reference dates", { system: id, entity: "component", details: Object.fromEntries([...suggest].map(([k, v]) => [k, `${v.product} ${v.eol}`])) });
    return `End-of-support dates filled for ${suggest.size} component(s) from the built-in reference (as of ${EOL_REF_AS_OF}). Check them against vendor notices.`;
  });
}

const INV_SOURCE = "Inventory (end of support)";

/** One POA&M item per unsupported product, mapped to SA-22. */
export async function inventoryPoams(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, [...EDITOR_ROLES, "SCA"], "create POA&M items");
    const { comps, status } = inventoryPicture(id);
    const groups = new Map<string, Component[]>();
    for (const c of comps) if (status.get(c.id) === "Unsupported") {
      const product = (c.kind === "Hardware" ? c.os || `${c.vendor} ${c.model}` : `${c.vendor} ${c.name} ${c.version}`).trim() || c.name;
      groups.set(product, [...(groups.get(product) ?? []), c]);
    }
    if (!groups.size) throw new Error("No components are past end of support without an exception.");
    const rev = revFor(id);
    const due = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
    let made = 0, updated = 0;
    tx(() => {
      for (const [product, list] of groups) {
        const weak = `Unsupported component: ${product}`.slice(0, 300);
        const desc = [`Source: ${INV_SOURCE}`, `End of vendor support: ${list[0].eol_date}`, `Affected components (${list.length}): ${list.map((c) => c.name).join(", ")}`].join("\n");
        const existing = get<{ id: number }>("SELECT id FROM poam_items WHERE system_id = ? AND source = ? AND weakness = ? AND status IN ('Open','Ongoing')", id, INV_SOURCE, weak);
        if (existing) { run("UPDATE poam_items SET description = ?, updated_at = datetime('now') WHERE id = ?", desc, existing.id); updated++; continue; }
        run("INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, scheduled_completion, remediation_plan) VALUES (?,?,?,?,?,?,?,?)",
          id, withRev(rev, "sa-22"), weak, desc, INV_SOURCE, "High", due, "Upgrade or replace with a supported version, or obtain extended vendor support and record it on the component.");
        made++;
      }
    });
    audit(u, "Created POA&M items for unsupported components", { system: id, details: { created: made, updated } });
    return `${made} POA&M item(s) created, ${updated} refreshed (one per unsupported product, mapped to SA-22, due in 90 days; adjust the date to your migration plan).`;
  });
}

export async function inventoryToAssessment(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SCA", "ISSM"], "record inventory results as an assessment");
    const rev = revFor(id);
    const selected = new Set(systemControls(id).filter((r) => r.included).map((r) => r.control_id));
    const rows = inventoryResults(id).map((r) => ({ ...r, cid: withRev(rev, r.control) })).filter((r) => selected.has(r.cid));
    if (!rows.length) throw new Error("Nothing to assess, or CM-8 and SA-22 are not selected for this system.");
    const aid = tx(() => {
      const a = Number(run("INSERT INTO assessments(system_id, name, kind, status, assessor_id, start_date, end_date, scope, methodology, control_ids) VALUES (?,?,?,?,?,date('now'),date('now'),?,?,?)",
        id, `Inventory review ${new Date().toISOString().slice(0, 10)}`, "Continuous Monitoring", "In Progress", u.id,
        "System hardware and software inventory, compared with hosts in current ACAS/Nessus scans and hosts reported by integrated security tools; vendor end-of-support dates.",
        "Automated review. CM-8: the inventory is not empty and contains every host seen in current scans. SA-22: no component is past vendor end of support without extended support or a documented exception, and no scan reports unsupported software.",
        JSON.stringify(rows.map((r) => r.cid))).lastInsertRowid);
      for (const r of rows) run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding, severity, assessed_by) VALUES (?,?,?,?,?,?,?,?,?)",
        a, r.cid, "", r.result, "Examine, Test", r.evidence, r.finding, r.severity, u.id);
      return a;
    });
    audit(u, "Recorded inventory results as assessment", { system: id, entity: "assessment", id: aid, details: { controls: rows.length } });
    return `/systems/${id}/assess/${aid}?ok=${encodeURIComponent("Inventory results recorded. Review, then mark the assessment Complete to update control status.")}`;
  });
}

/* ---------- Privacy threshold analysis / privacy impact assessment ---------- */

const PRIV_EDIT: RoleId[] = [...EDITOR_ROLES, "PO"];
const pick = <T extends readonly string[]>(v: string, allowed: T): T[number] => (isOneOf(allowed, v) ? v : allowed[0]) as T[number];
const PIA_ONLY = ["authority", "purpose", "uses", "sharing_detail", "contractor_clauses", "consent", "safeguards", "minimization", "risks", "published_url", "sources", "methods", "sharing"];

export async function savePrivacy(fd: FormData) {
  moduleForm("privacy");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, PRIV_EDIT, "edit the PTA/PIA");
    const prev = privacyRecord(id);
    const t = (k: string, max = 4000) => s(fd, k).slice(0, max);
    const arr = (k: string, allowed: readonly string[]) => [...new Set(fd.getAll(k).map(String).filter((x) => allowed.includes(x)))];
    let omb: string | null;
    try { omb = isoDate(s(fd, "omb_expiration")); } catch { throw new Error("OMB expiration: enter a date."); }
    const v: Record<string, string | null> = {
      collects_pii: pick(s(fd, "collects_pii"), PRIV_YN), other_pii: t("other_pii", 1000), record_count: pick(s(fd, "record_count"), RECORD_COUNTS),
      ssn_justification: t("ssn_justification"), retrieved_by_id: pick(s(fd, "retrieved_by_id"), PRIV_YN), sorn_id: t("sorn_id", 200), sorn_citation: t("sorn_citation", 500),
      public_collection: pick(s(fd, "public_collection"), PRIV_YN), omb_control: t("omb_control", 50), omb_expiration: omb, phi: pick(s(fd, "phi"), PRIV_YN),
      retention: t("retention", 1000), pas: pick(s(fd, "pas"), PAS), pii_impact: pick(s(fd, "pii_impact"), IMPACTS), impact_rationale: t("impact_rationale"),
      authority: t("authority"), purpose: t("purpose"), uses: t("uses"), sharing_detail: t("sharing_detail"), contractor_clauses: pick(s(fd, "contractor_clauses"), PRIV_YN),
      consent: t("consent"), safeguards: t("safeguards", 8000), minimization: t("minimization"), risks: t("risks", 8000), published_url: t("published_url", 500),
      subjects: JSON.stringify(arr("subjects", SUBJECTS)), categories: JSON.stringify(arr("categories", PII_CATEGORIES)),
      sources: JSON.stringify(arr("sources", PRIV_SOURCES)), methods: JSON.stringify(arr("methods", METHODS)), sharing: JSON.stringify(arr("sharing", SHARING)),
    };
    // PIA sections the form did not show (the saved PTA said no PII) keep their saved values.
    if (!fd.has("_pia")) for (const k of PIA_ONLY) {
      const pv = prev ? (prev as unknown as Record<string, unknown>)[k] : undefined;
      v[k] = Array.isArray(pv) ? JSON.stringify(pv) : ((pv as string | undefined) ?? (k === "sources" || k === "methods" || k === "sharing" ? "[]" : ""));
    }
    if (v.published_url && !/^https?:\/\//i.test(v.published_url)) throw new Error("Published PIA link must start with http:// or https://.");
    const reopen = prev && prev.status !== "Draft";
    const cols = Object.keys(v);
    tx(() => {
      if (prev) run(`UPDATE privacy_assessments SET ${cols.map((k) => `${k} = ?`).join(", ")}, status = 'Draft', updated_by = ?, updated_at = datetime('now') WHERE system_id = ?`, ...cols.map((k) => v[k]), u.id, id);
      else run(`INSERT INTO privacy_assessments(system_id, ${cols.join(", ")}, updated_by, updated_at) VALUES (?, ${cols.map(() => "?").join(",")}, ?, datetime('now'))`, id, ...cols.map((k) => v[k]), u.id);
      if (v.collects_pii) run("UPDATE systems SET privacy_pii = ? WHERE id = ?", v.collects_pii === "Yes" ? 1 : 0, id);
    });
    startTask(id, "P-13", u.id);
    audit(u, prev ? "Updated PTA/PIA" : "Started PTA/PIA", { system: id, entity: "privacy", id, details: { collects_pii: v.collects_pii, reopened: reopen ? prev!.status : undefined } });
    return reopen ? `Saved. The ${prev!.status === "Approved" ? "approved" : "submitted"} PTA/PIA is back to Draft; submit it again for privacy officer approval.` : "PTA/PIA saved.";
  });
}

/** submit (editor or privacy officer), then approve or return (privacy officer). */
export async function privacyWorkflow(fd: FormData) {
  moduleForm("privacy");
  await handle(fd, (u) => {
    const id = sysId(fd);
    const op = s(fd, "op");
    const rec = privacyRecord(id);
    if (!rec) throw new Error("Start the PTA first.");
    if (op === "submit") {
      assertRole(u, id, PRIV_EDIT, "submit the PTA/PIA");
      if (rec.status !== "Draft") throw new Error(`The PTA/PIA is already ${rec.status}.`);
      const det = determination(rec);
      if (det.required === null) throw new Error("Answer whether the system handles PII before submitting.");
      const must = privacyPicture(id).obs.filter((o) => ["pta", "authority", "purpose"].includes(o.key) && o.state === "Open");
      if (must.length) throw new Error(`Complete these before submitting: ${must.map((o) => `${o.label} (${o.detail.replace(/\.$/, "")})`).join("; ")}.`);
      run("UPDATE privacy_assessments SET status = 'Submitted', submitted_at = datetime('now'), submitted_by = ?, review_note = '' WHERE system_id = ?", u.id, id);
      audit(u, "Submitted PTA/PIA", { system: id, entity: "privacy", id });
      return `Submitted for privacy officer review (${det.required ? "PTA and PIA" : "PTA only: no PII"}).`;
    }
    assertRole(u, id, ["PO"], op === "approve" ? "approve the PTA/PIA" : "return the PTA/PIA");
    if (rec.status !== "Submitted") throw new Error("Only a submitted PTA/PIA can be approved or returned.");
    if (op === "approve") {
      const today = new Date().toISOString().slice(0, 10);
      let next: string | null;
      try { next = isoDate(s(fd, "next_review")); } catch { throw new Error("Next review: enter a date."); }
      next ??= addYears(today, PIA_REVIEW_YEARS);
      if (next <= today) throw new Error("The next review date must be in the future.");
      run("UPDATE privacy_assessments SET status = 'Approved', approved_at = ?, approved_by = ?, approver_name = ?, next_review = ?, review_note = ? WHERE system_id = ?", today, u.id, u.display_name, next, s(fd, "note").slice(0, 2000), id);
      audit(u, "Approved PTA/PIA", { system: id, entity: "privacy", id, details: { next_review: next } });
      return `Approved. Next review due ${next}.`;
    }
    if (op === "return") {
      const note = s(fd, "note").slice(0, 2000);
      if (!note) throw new Error("Say what needs to change.");
      run("UPDATE privacy_assessments SET status = 'Draft', review_note = ? WHERE system_id = ?", note, id);
      audit(u, "Returned PTA/PIA", { system: id, entity: "privacy", id, details: { note } });
      return "Returned to Draft with your comments.";
    }
    throw new Error("Unknown action.");
  });
}

export async function privacyToAssessment(fd: FormData) {
  moduleForm("privacy");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SCA", "ISSM", "PO"], "record privacy results as an assessment");
    if (revFor(id) !== "rev5") throw new Error("RA-8 and the PT family are Rev. 5 controls; this system uses Rev. 4.");
    const selected = new Set(systemControls(id).filter((r) => r.included).map((r) => r.control_id));
    const rows = privacyResults(id).filter((r) => selected.has(r.control));
    if (!rows.length) throw new Error("Nothing to assess: answer the PTA, and select RA-8 or the PT controls (apply the privacy baseline overlay in Select).");
    const aid = tx(() => {
      const a = Number(run("INSERT INTO assessments(system_id, name, kind, status, assessor_id, start_date, end_date, scope, methodology, control_ids) VALUES (?,?,?,?,?,date('now'),date('now'),?,?,?)",
        id, `Privacy review ${new Date().toISOString().slice(0, 10)}`, "Continuous Monitoring", "In Progress", u.id,
        "The system's privacy threshold analysis and privacy impact assessment record.",
        "Automated review of the PTA/PIA record. Each control is Satisfied when every obligation the PTA answers create for it (approved and current PIA, legal authority, purpose, privacy notice or Privacy Act Statement, SORN, SSN justification) is documented.",
        JSON.stringify(rows.map((r) => r.control))).lastInsertRowid);
      for (const r of rows) run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding, severity, assessed_by) VALUES (?,?,?,?,?,?,?,?,?)",
        a, r.control, "", r.result, "Examine", r.evidence, r.finding, r.severity, u.id);
      return a;
    });
    audit(u, "Recorded privacy results as assessment", { system: id, entity: "assessment", id: aid, details: { controls: rows.length } });
    return `/systems/${id}/assess/${aid}?ok=${encodeURIComponent("Privacy results recorded. Review, then mark the assessment Complete to update control status.")}`;
  });
}

/* ---------- Interconnections and agreements (SP 800-47, CA-3) ---------- */

const IC_FIELDS = ["name", "partner_system", "partner_org", "partner_system_id", "partner_poc", "partner_ato", "partner_ato_expiration", "partner_impact", "direction", "method", "data_types", "classification", "ports", "pii_shared", "cds", "cds_product", "cds_baseline", "security_controls", "agreement_type", "agreement_ref", "artifact_id", "signed_date", "expiration_date", "last_review", "local_signatory", "partner_signatory", "status", "notes"] as const;

function icFromForm(fd: FormData, id: number, u: User): IcDraft {
  const t = (k: string, max = 300) => s(fd, k).slice(0, max);
  const date = (k: string, label: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error(`${label}: enter a date.`); } };
  const one = <T extends readonly string[]>(k: string, list: T, dflt: T[number]) => (isOneOf(list, s(fd, k)) ? s(fd, k) : dflt);
  const name = t("name");
  if (!name) throw new Error("Give the interconnection a name.");
  let partnerId: number | null = n(fd, "partner_system_id") || null;
  if (partnerId) {
    if (partnerId === id) throw new Error("A system cannot interconnect with itself.");
    if (!getSystem(partnerId) || !canView(u, partnerId)) throw new Error("Partner system not found.");
  } else partnerId = null;
  if (!partnerId && !t("partner_system") && !t("partner_org")) throw new Error("Name the partner system or organization.");
  let artifactId: number | null = n(fd, "artifact_id") || null;
  if (artifactId && !get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", artifactId, id)) artifactId = null;
  const signed = date("signed_date", "Signed"), exp = date("expiration_date", "Expires"), rev = date("last_review", "Last review");
  if (signed && exp && exp <= signed) throw new Error("The agreement must expire after it is signed.");
  const today = new Date().toISOString().slice(0, 10);
  if (signed && signed > today) throw new Error("The signed date is in the future.");
  if (rev && rev > today) throw new Error("The last review date is in the future.");
  return {
    name, partner_system: t("partner_system"), partner_org: t("partner_org"), partner_system_id: partnerId, partner_poc: t("partner_poc", 500),
    partner_ato: one("partner_ato", IC_PARTNER_ATO, "Unknown"), partner_ato_expiration: date("partner_ato_expiration", "Partner ATO expiration"), partner_impact: one("partner_impact", IC_IMPACTS, ""),
    direction: one("direction", IC_DIRECTIONS, "Bidirectional"), method: one("method", IC_METHODS, "Other"), data_types: t("data_types", 1000), classification: one("classification", IC_CLASSIFICATIONS, "Unclassified"),
    ports: t("ports", 1000), pii_shared: fd.get("pii_shared") ? 1 : 0, cds: fd.get("cds") ? 1 : 0, cds_product: t("cds_product", 200), cds_baseline: isOneOf(CDS_BASELINE, s(fd, "cds_baseline")) ? s(fd, "cds_baseline") : "",
    security_controls: t("security_controls", 4000),
    agreement_type: one("agreement_type", IC_AGREEMENTS, "None"), agreement_ref: t("agreement_ref", 200), artifact_id: artifactId,
    signed_date: signed, expiration_date: exp, last_review: rev, local_signatory: t("local_signatory"), partner_signatory: t("partner_signatory"),
    status: one("status", IC_STATUSES, "Active"), notes: t("notes", 4000),
  };
}

export async function saveInterconnection(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit interconnections");
    const iid = n(fd, "ic_id");
    if (iid && !get("SELECT 1 AS x FROM interconnections WHERE id = ? AND system_id = ?", iid, id)) throw new Error("Interconnection not found.");
    const c = icFromForm(fd, id, u);
    if (iid) {
      run(`UPDATE interconnections SET ${IC_FIELDS.map((k) => `${k} = ?`).join(", ")}, updated_by = ?, updated_at = datetime('now') WHERE id = ?`, ...IC_FIELDS.map((k) => c[k]), u.id, iid);
      audit(u, "Updated interconnection", { system: id, entity: "interconnection", id: iid, details: { name: c.name, agreement: c.agreement_type, status: c.status } });
      return withParam(`/systems/${id}/interconnections`, "ok", `${c.name} saved.`);
    }
    const nid = Number(run(`INSERT INTO interconnections(system_id, ${IC_FIELDS.join(", ")}, updated_by) VALUES (?, ${IC_FIELDS.map(() => "?").join(",")}, ?)`, id, ...IC_FIELDS.map((k) => c[k]), u.id).lastInsertRowid);
    startTask(id, "C-1", u.id);
    audit(u, "Added interconnection", { system: id, entity: "interconnection", id: nid, details: { name: c.name, partner: c.partner_system || c.partner_org, agreement: c.agreement_type } });
    return `${c.name} added.`;
  });
}

export async function deleteInterconnection(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["ISSM", "ISSO", "SO"], "delete interconnections");
    const row = get<{ id: number; name: string }>("SELECT id, name FROM interconnections WHERE id = ? AND system_id = ?", n(fd, "ic_id"), id);
    if (!row) throw new Error("Interconnection not found.");
    run("DELETE FROM interconnections WHERE id = ?", row.id);
    audit(u, "Deleted interconnection", { system: id, entity: "interconnection", id: row.id, details: { name: row.name } });
    return `${row.name} deleted. To keep the record of a connection that was shut down, set it to Disconnected instead.`;
  });
}

/** Record today's annual review of a signed agreement. */
export async function reviewInterconnection(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "record agreement reviews");
    const row = get<{ id: number; name: string; signed_date: string | null }>("SELECT id, name, signed_date FROM interconnections WHERE id = ? AND system_id = ?", n(fd, "ic_id"), id);
    if (!row) throw new Error("Interconnection not found.");
    if (!row.signed_date) throw new Error("Record the signed agreement first.");
    const today = new Date().toISOString().slice(0, 10);
    run("UPDATE interconnections SET last_review = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?", today, u.id, row.id);
    audit(u, "Reviewed interconnection agreement", { system: id, entity: "interconnection", id: row.id, details: { name: row.name, reviewed: today } });
    return `Review of the ${row.name} agreement recorded for ${today}. Next review due ${icAddDays(today, IC_REVIEW_DAYS)}.`;
  });
}

const IC_SOURCE = "Interconnection agreements";

/** One CA-3 POA&M item per active interconnection that needs action. */
export async function interconnectPoams(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, [...EDITOR_ROLES, "SCA"], "create POA&M items");
    const { list, check } = interconnectPicture(id);
    const bad = list.filter((c) => c.status === "Active" && icNeedsAction(check.get(c.id)!));
    if (!bad.length) throw new Error("No active interconnection needs action.");
    const rev = revFor(id);
    let made = 0, updated = 0;
    tx(() => {
      for (const c of bad) {
        const k = check.get(c.id)!;
        const weak = `Interconnection ${c.name}: ${k.state === "Current" ? "partner authorization" : k.state.toLowerCase()}`.slice(0, 300);
        const desc = [`Source: ${IC_SOURCE}`, `Partner: ${[c.partner_system, c.partner_org].filter(Boolean).join(", ")}`, ...k.issues, ...(k.partnerIssue ? [k.partnerIssue] : [])].join("\n");
        const severity = k.state === "No agreement" || k.state === "Expired" || k.state === "Unsigned" ? (c.pii_shared || c.classification !== "Unclassified" ? "High" : "Moderate") : "Low";
        const days = poamDays(remediationTimelines(), severity);
        const existing = openPoamByPrefix(id, IC_SOURCE, `Interconnection ${c.name}:`);
        if (existing) { run("UPDATE poam_items SET weakness = ?, description = ?, updated_at = datetime('now') WHERE id = ?", weak, desc, existing.id); updated++; continue; }
        run("INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, scheduled_completion, remediation_plan) VALUES (?,?,?,?,?,?,?,?)",
          id, withRev(rev, "ca-3"), weak, desc, IC_SOURCE, severity, icAddDays(new Date().toISOString().slice(0, 10), days),
          k.state === "Review due" ? "Review the agreement with the partner and record the review." : k.state === "Current" ? "Confirm the partner system's authorization, or limit or disconnect the exchange." : "Negotiate and sign an ISA or MOU/MOA with the partner (SP 800-47 Rev. 1), or disconnect.");
        made++;
      }
    });
    audit(u, "Created POA&M items for interconnections", { system: id, details: { created: made, updated } });
    return `${made} POA&M item(s) created, ${updated} refreshed (CA-3).`;
  });
}

export async function interconnectToAssessment(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SCA", "ISSM"], "record interconnection results as an assessment");
    const cid = withRev(revFor(id), "ca-3");
    if (!systemControls(id).some((r) => r.included && r.control_id === cid)) throw new Error("CA-3 is not selected for this system.");
    const r = interconnectPicture(id).result;
    if (!r) throw new Error("No active interconnections to assess.");
    const aid = tx(() => {
      const a = Number(run("INSERT INTO assessments(system_id, name, kind, status, assessor_id, start_date, end_date, scope, methodology, control_ids) VALUES (?,?,?,?,?,date('now'),date('now'),?,?,?)",
        id, `Interconnection review ${new Date().toISOString().slice(0, 10)}`, "Continuous Monitoring", "In Progress", u.id,
        "Active system interconnections and their ISA, MOU/MOA or other agreements.",
        "Automated review of the interconnection register. CA-3 is Satisfied when every active interconnection has a signed, unexpired agreement reviewed within the last year, and the partner system is authorized.",
        JSON.stringify([cid])).lastInsertRowid);
      run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding, severity, assessed_by) VALUES (?,?,?,?,?,?,?,?,?)",
        a, cid, "", r.result, "Examine", r.evidence, r.finding, r.severity, u.id);
      return a;
    });
    audit(u, "Recorded interconnection results as assessment", { system: id, entity: "assessment", id: aid });
    return `/systems/${id}/assess/${aid}?ok=${encodeURIComponent("Interconnection results recorded. Review, then mark the assessment Complete to update control status.")}`;
  });
}

/* ---------- Media sanitization ---------- */

const SAN_FIELDS = ["component_id", "media_type", "description", "serial", "classification", "method", "technique", "tool", "performed_on", "performed_by", "verified_on", "verified_by", "verification", "destination", "artifact_id", "notes"] as const;

function sanitizationFromForm(fd: FormData, id: number): SanitizationDraft {
  const t = (k: string, max = 300) => s(fd, k).slice(0, max);
  const date = (k: string, label: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error(`${label}: enter a date.`); } };
  const one = <T extends readonly string[]>(k: string, list: T, dflt: T[number] | "") => (isOneOf(list, s(fd, k)) ? s(fd, k) : dflt);
  const method = one("method", SAN_METHODS, "");
  if (!method) throw new Error("Choose the sanitization method: Clear, Purge or Destroy.");
  const performed = date("performed_on", "Date");
  if (!performed) throw new Error("Enter the date the media was sanitized.");
  const today = new Date().toISOString().slice(0, 10);
  if (performed > today) throw new Error("The date is in the future.");
  const verified = date("verified_on", "Verified on");
  if (verified && (verified < performed || verified > today)) throw new Error("The verification date must be on or after the sanitization date, and not in the future.");
  let comp: number | null = n(fd, "component_id") || null;
  if (comp && !get("SELECT 1 AS x FROM components WHERE id = ? AND system_id = ?", comp, id)) comp = null;
  let art: number | null = n(fd, "artifact_id") || null;
  if (art && !get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", art, id)) art = null;
  return {
    component_id: comp, media_type: one("media_type", SAN_MEDIA, "Other"), description: t("description"), serial: t("serial", 200), classification: one("classification", SAN_CLASSIFICATIONS, ""),
    method, technique: one("technique", SAN_TECHNIQUES, ""), tool: t("tool"), performed_on: performed, performed_by: t("performed_by", 200),
    verified_on: verified, verified_by: t("verified_by", 200), verification: one("verification", SAN_VERIFICATIONS, ""), destination: one("destination", SAN_DESTINATIONS, ""), artifact_id: art, notes: t("notes", 4000),
  };
}

export async function saveSanitization(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "record media sanitization");
    const rid = n(fd, "record_id");
    if (rid && !get("SELECT 1 AS x FROM media_sanitization WHERE id = ? AND system_id = ?", rid, id)) throw new Error("Record not found.");
    const r = sanitizationFromForm(fd, id);
    const back = `/systems/${id}/inventory/sanitization`;
    if (rid) {
      run(`UPDATE media_sanitization SET ${SAN_FIELDS.map((k) => `${k} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...SAN_FIELDS.map((k) => r[k]), rid);
      audit(u, "Updated media sanitization record", { system: id, entity: "sanitization", id: rid, details: { serial: r.serial, method: r.method } });
      return withParam(back, "ok", "Record saved.");
    }
    const nid = Number(run(`INSERT INTO media_sanitization(system_id, ${SAN_FIELDS.join(", ")}, created_by) VALUES (?, ${SAN_FIELDS.map(() => "?").join(",")}, ?)`, id, ...SAN_FIELDS.map((k) => r[k]), u.id).lastInsertRowid);
    audit(u, "Recorded media sanitization", { system: id, entity: "sanitization", id: nid, details: { media: r.media_type, serial: r.serial, method: r.method, performed_on: r.performed_on } });
    return "Sanitization recorded.";
  });
}

/** Import sanitization records from a spreadsheet (a destruction vendor's list, or the log's own CSV). Rows already logged (same serial and date) are skipped. */
export async function importSanitizationCsv(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, async (u) => {
    const id = sysId(fd); editor(u, id, "record media sanitization");
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
    if (f.size > 10 * 1024 * 1024) throw new Error("The file is larger than 10 MB.");
    const comps = all<{ id: number; name: string }>("SELECT id, name FROM components WHERE system_id = ?", id);
    const { items, errors, notes } = sanitizationFromRows(readTable(f.name, Buffer.from(await f.arrayBuffer()), hasColumns(/date/i, /method/i)).rows, comps, isoDate);
    if (!items.length) throw new Error(errors[0] ?? "No records found.");
    let added = 0, skipped = 0;
    tx(() => {
      const logged = all<{ serial: string; performed_on: string; media_type: string; method: string; description: string; tool: string }>("SELECT serial, performed_on, media_type, method, description, tool FROM media_sanitization WHERE system_id = ?", id);
      const { fresh, skipped: s } = unloggedSanitization(logged, items);
      skipped = s;
      for (const r of fresh) {
        run(`INSERT INTO media_sanitization(system_id, ${SAN_FIELDS.join(", ")}, created_by) VALUES (?, ${SAN_FIELDS.map(() => "?").join(",")}, ?)`, id, ...SAN_FIELDS.map((k) => r[k]), u.id);
        added++;
      }
    });
    audit(u, "Imported media sanitization records", { system: id, entity: "sanitization", details: { file: f.name, added, skipped, errors: errors.slice(0, 20), notes: notes.slice(0, 20) } });
    return `${added ? `${added} record(s) imported${skipped ? `, ${skipped} already logged` : ""}` : `Nothing new: ${skipped} record(s) already logged`}${errors.length ? `. ${errors.length} row(s) skipped: ${errors.slice(0, 3).join(" ").replace(/\.$/, "")}` : ""}${notes.length ? `. ${notes.slice(0, 2).join(" ").replace(/\.$/, "")}` : ""}.`;
  });
}

export async function deleteSanitization(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SO", "ISSM", "ISSO"], "delete sanitization records");
    const rid = n(fd, "record_id");
    const row = get<{ serial: string; method: string }>("SELECT serial, method FROM media_sanitization WHERE id = ? AND system_id = ?", rid, id);
    if (!row) throw new Error("Record not found.");
    run("UPDATE maintenance_records SET sanitization_id = NULL WHERE sanitization_id = ?", rid);
    run("DELETE FROM media_sanitization WHERE id = ?", rid);
    audit(u, "Deleted media sanitization record", { system: id, entity: "sanitization", id: rid, details: row });
    return "Record deleted.";
  });
}

/* ---------- Maintenance log ---------- */

const MAINT_FIELDS = ["component_id", "performed_on", "kind", "mode", "description", "performed_by", "organization", "authorized", "escort", "approved_by", "tools", "diag_media",
  "mfa", "session_ended", "removed", "offsite_media", "sanitization_id", "checked_by", "checked_on", "artifact_id", "notes"] as const;

function maintenanceFromForm(fd: FormData, id: number): MaintDraft {
  const t = (k: string, max = 200) => s(fd, k).slice(0, max);
  const date = (k: string, label: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error(`${label}: enter a date.`); } };
  const one = <T extends readonly string[]>(k: string, list: T, dflt: T[number] | "") => (isOneOf(list, s(fd, k)) ? s(fd, k) : dflt);
  const performed = date("performed_on", "Date");
  if (!performed) throw new Error("Enter the date of the maintenance.");
  const today = new Date().toISOString().slice(0, 10);
  if (performed > today) throw new Error("The date is in the future.");
  const description = t("description", 2000);
  if (!description) throw new Error("Describe what was done.");
  const checked = date("checked_on", "Checked on");
  if (checked && (checked < performed || checked > today)) throw new Error("The check must be on or after the maintenance date, and not in the future.");
  const owned = (k: string, table: string) => { const v = n(fd, k) || null; return v && get(`SELECT 1 AS x FROM ${table} WHERE id = ? AND system_id = ?`, v, id) ? v : null; };
  const mode = one("mode", MAINT_MODES, "On site") as string;
  const remote = mode === "Nonlocal (remote)", offsite = mode === "Off site";
  return {
    component_id: owned("component_id", "components"), performed_on: performed, kind: one("kind", MAINT_KINDS, "Other"), mode, description,
    performed_by: t("performed_by"), organization: t("organization"), authorized: fd.get("authorized") ? 1 : 0, escort: t("escort"), approved_by: t("approved_by"),
    tools: t("tools", 500), diag_media: one("diag_media", MAINT_DIAG, ""),
    // Remote-session answers mean nothing for on-site work, and media handling only for equipment that left.
    mfa: remote && fd.get("mfa") ? 1 : 0, session_ended: remote && fd.get("session_ended") ? 1 : 0, removed: t("removed", 1000),
    offsite_media: offsite ? one("offsite_media", MAINT_OFFSITE, "") : "", sanitization_id: offsite ? owned("sanitization_id", "media_sanitization") : null,
    checked_by: t("checked_by"), checked_on: checked, artifact_id: owned("artifact_id", "artifacts"), notes: t("notes", 4000),
  };
}

export async function saveMaintenance(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "record maintenance");
    const rid = n(fd, "record_id");
    if (rid && !get("SELECT 1 AS x FROM maintenance_records WHERE id = ? AND system_id = ?", rid, id)) throw new Error("Record not found.");
    const r = maintenanceFromForm(fd, id);
    const back = `/systems/${id}/inventory/maintenance`;
    if (rid) {
      run(`UPDATE maintenance_records SET ${MAINT_FIELDS.map((k) => `${k} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...MAINT_FIELDS.map((k) => r[k]), rid);
      audit(u, "Updated maintenance record", { system: id, entity: "maintenance", id: rid, details: { performed_on: r.performed_on, kind: r.kind, mode: r.mode } });
      return withParam(back, "ok", "Record saved.");
    }
    const nid = Number(run(`INSERT INTO maintenance_records(system_id, ${MAINT_FIELDS.join(", ")}, created_by) VALUES (?, ${MAINT_FIELDS.map(() => "?").join(",")}, ?)`, id, ...MAINT_FIELDS.map((k) => r[k]), u.id).lastInsertRowid);
    audit(u, "Recorded maintenance", { system: id, entity: "maintenance", id: nid, details: { performed_on: r.performed_on, kind: r.kind, mode: r.mode, performed_by: r.performed_by } });
    return "Maintenance recorded.";
  });
}

/** Import maintenance records from a spreadsheet (a ticketing or vendor export, or the log's own CSV). Rows already logged are skipped. */
export async function importMaintenance(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, async (u) => {
    const id = sysId(fd); editor(u, id, "record maintenance");
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
    if (f.size > 10 * 1024 * 1024) throw new Error("The file is larger than 10 MB.");
    const comps = all<{ id: number; name: string }>("SELECT id, name FROM components WHERE system_id = ?", id);
    const { items, errors, notes } = maintFromRows(readTable(f.name, Buffer.from(await f.arrayBuffer()), hasColumns(/date|opened|performed/i, /description|summary/i)).rows, comps, isoDate);
    if (!items.length) throw new Error(errors[0] ?? "No records found.");
    let added = 0, skipped = 0;
    tx(() => {
      const logged = all<{ performed_on: string; description: string; performed_by: string }>("SELECT performed_on, description, performed_by FROM maintenance_records WHERE system_id = ?", id);
      const { fresh, skipped: s2 } = unloggedMaintenance(logged, items);
      skipped = s2;
      for (const r of fresh) {
        run(`INSERT INTO maintenance_records(system_id, ${MAINT_FIELDS.join(", ")}, created_by) VALUES (?, ${MAINT_FIELDS.map(() => "?").join(",")}, ?)`, id, ...MAINT_FIELDS.map((k) => r[k]), u.id);
        added++;
      }
    });
    audit(u, "Imported maintenance records", { system: id, entity: "maintenance", details: { file: f.name, added, skipped, errors: errors.slice(0, 20), notes: notes.slice(0, 20) } });
    return `${added ? `${added} record(s) imported${skipped ? `, ${skipped} already logged` : ""}` : `Nothing new: ${skipped} record(s) already logged`}${errors.length ? `. ${errors.length} row(s) skipped: ${errors.slice(0, 3).join(" ").replace(/\.$/, "")}` : ""}${notes.length ? `. ${notes.slice(0, 2).join(" ").replace(/\.$/, "")}` : ""}.${added ? " Record each one's approval, escort and the check afterward." : ""}`;
  });
}

/** The authorized maintenance personnel list (MA-5a): op "save" adds or updates an entry, op "delete" removes one. */
export async function maintPersonAction(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, (u) => {
    const id = sysId(fd), op = s(fd, "op"), pid = n(fd, "person_id");
    if (pid && !get("SELECT 1 AS x FROM maintenance_personnel WHERE id = ? AND system_id = ?", pid, id)) throw new Error("Entry not found.");
    const back = `/systems/${id}/inventory/maintenance#personnel`;
    if (op === "delete") {
      assertRole(u, id, ["SO", "ISSM", "ISSO"], "remove authorized maintenance personnel");
      const row = get<{ name: string; organization: string }>("SELECT name, organization FROM maintenance_personnel WHERE id = ?", pid);
      run("DELETE FROM maintenance_personnel WHERE id = ?", pid);
      audit(u, "Removed authorized maintenance personnel", { system: id, entity: "maintenance_personnel", id: pid, details: row });
      return withParam(back, "ok", "Removed from the list.");
    }
    editor(u, id, "keep the authorized maintenance personnel list");
    const name = s(fd, "name").slice(0, 200), organization = s(fd, "organization").slice(0, 200);
    if (!name && !organization) throw new Error("Enter a name, or an organization to list as a whole.");
    let until: string | null = null;
    try { until = isoDate(s(fd, "authorized_until")); } catch { throw new Error("Authorized until: enter a date."); }
    const v = [name, organization, s(fd, "access").slice(0, 300), fd.get("unescorted") ? 1 : 0, until, s(fd, "notes").slice(0, 2000)] as const;
    if (pid) {
      run("UPDATE maintenance_personnel SET name = ?, organization = ?, access = ?, unescorted = ?, authorized_until = ?, notes = ?, updated_at = datetime('now') WHERE id = ?", ...v, pid);
      audit(u, "Updated authorized maintenance personnel", { system: id, entity: "maintenance_personnel", id: pid, details: { name, organization, unescorted: !!v[3], until } });
      return withParam(back, "ok", "Entry saved.");
    }
    const nid = Number(run("INSERT INTO maintenance_personnel(system_id, name, organization, access, unescorted, authorized_until, notes, created_by) VALUES (?,?,?,?,?,?,?,?)", id, ...v, u.id).lastInsertRowid);
    audit(u, "Added authorized maintenance personnel", { system: id, entity: "maintenance_personnel", id: nid, details: { name, organization, unescorted: !!v[3], until } });
    return withParam(back, "ok", "Added to the list.");
  });
}

export async function deleteMaintenance(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SO", "ISSM", "ISSO"], "delete maintenance records");
    const rid = n(fd, "record_id");
    const row = get<{ performed_on: string; kind: string; mode: string }>("SELECT performed_on, kind, mode FROM maintenance_records WHERE id = ? AND system_id = ?", rid, id);
    if (!row) throw new Error("Record not found.");
    run("DELETE FROM maintenance_records WHERE id = ?", rid);
    audit(u, "Deleted maintenance record", { system: id, entity: "maintenance", id: rid, details: row });
    return "Record deleted.";
  });
}

/* ---------- Role appointments ---------- */

export async function appointmentAction(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SO", "ISSM"], "record role appointments");
    const userId = n(fd, "user_id"), role = s(fd, "role");
    if (s(fd, "op") === "remove") { removeAppointment(u, id, userId, role); return "Appointment removed."; }
    saveAppointment(u, id, { user_id: userId, role, signed_on: s(fd, "signed_on"), appointed_by: s(fd, "appointed_by"), reference: s(fd, "reference"), artifact_id: n(fd, "artifact_id") || null, expires_on: s(fd, "expires_on") });
    return "Appointment recorded.";
  });
}

/** Which roles need a written appointment (administrators). */
export async function appointmentRolesAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const keep = setAppointmentRoles(a, fd.getAll("role").map(String));
    return keep.length ? `Written appointments are expected for ${keep.join(", ")}.` : "No role needs a written appointment.";
  });
}

/* ---------- Cryptographic inventory ---------- */

const CRYPTO_FIELDS = ["component_id", "name", "use", "protects_cui", "algorithms", "module", "vendor", "validation", "cmvp_cert", "cert_status", "sunset_date", "quantum", "pq_plan", "pq_target", "status", "notes"] as const;
const CRYPTO_SOURCE = "Cryptographic inventory";

function cryptoFromForm(fd: FormData, id: number): CryptoDraft {
  const t = (k: string, max = 300) => s(fd, k).slice(0, max);
  const date = (k: string, label: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error(`${label}: enter a date.`); } };
  const one = <T extends readonly string[]>(k: string, list: T, dflt: T[number]) => (isOneOf(list, s(fd, k)) ? s(fd, k) : dflt);
  const name = t("name");
  if (!name) throw new Error("Say where the cryptography is used, for example Portal TLS.");
  let comp: number | null = n(fd, "component_id") || null;
  if (comp && !get("SELECT 1 AS x FROM components WHERE id = ? AND system_id = ?", comp, id)) comp = null;
  const validation = one("validation", CRYPTO_VALIDATIONS, "Unknown");
  const fips = validation === "FIPS 140-3" || validation === "FIPS 140-2";
  return {
    component_id: comp, name, use: one("use", CRYPTO_USES, "Other"), protects_cui: fd.get("protects_cui") ? 1 : 0, algorithms: t("algorithms", 1000), module: t("module"), vendor: t("vendor", 200),
    validation, cmvp_cert: fips ? t("cmvp_cert", 100) : "", cert_status: fips ? one("cert_status", CRYPTO_CERT_STATUSES, "") : "", sunset_date: fips ? date("sunset_date", "Validation sunset") : null,
    quantum: isOneOf(CRYPTO_QUANTUM, s(fd, "quantum")) ? s(fd, "quantum") : "", pq_plan: t("pq_plan", 2000), pq_target: date("pq_target", "Planned migration"),
    status: one("status", CRYPTO_STATUSES, "In use"), notes: t("notes", 4000),
  };
}

export async function saveCryptoItem(fd: FormData) {
  moduleForm("crypto");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the cryptographic inventory");
    const cid = n(fd, "crypto_id");
    if (cid && !get("SELECT 1 AS x FROM crypto_items WHERE id = ? AND system_id = ?", cid, id)) throw new Error("Cryptographic use not found.");
    const c = cryptoFromForm(fd, id);
    if (cid) {
      run(`UPDATE crypto_items SET ${CRYPTO_FIELDS.map((k) => `${k} = ?`).join(", ")}, updated_by = ?, updated_at = datetime('now') WHERE id = ?`, ...CRYPTO_FIELDS.map((k) => c[k]), u.id, cid);
      audit(u, "Updated cryptographic use", { system: id, entity: "crypto", id: cid, details: { name: c.name, validation: c.validation, status: c.status } });
      return withParam(`/systems/${id}/crypto`, "ok", `${c.name} saved.`);
    }
    const nid = Number(run(`INSERT INTO crypto_items(system_id, ${CRYPTO_FIELDS.join(", ")}, updated_by, updated_at) VALUES (?, ${CRYPTO_FIELDS.map(() => "?").join(",")}, ?, datetime('now'))`, id, ...CRYPTO_FIELDS.map((k) => c[k]), u.id).lastInsertRowid);
    audit(u, "Added cryptographic use", { system: id, entity: "crypto", id: nid, details: { name: c.name, validation: c.validation } });
    return `${c.name} added.`;
  });
}

/** Import cryptographic uses from a spreadsheet (the inventory's own CSV, or the same columns). Names already listed are skipped. */
export async function importCryptoCsv(fd: FormData) {
  moduleForm("crypto");
  await handle(fd, async (u) => {
    const id = sysId(fd); editor(u, id, "import a cryptographic inventory");
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
    if (f.size > 10 * 1024 * 1024) throw new Error("The file is larger than 10 MB.");
    const { added, skipped, errors, notes } = importCrypto(u, id, { name: f.name, data: Buffer.from(await f.arrayBuffer()) });
    return `${added} cryptographic use(s) imported${skipped ? `, ${skipped} already listed` : ""}${errors.length ? `. ${errors.length} row(s) skipped: ${errors.slice(0, 3).join(" ").replace(/\.$/, "")}` : ""}${notes.length ? `. ${notes.slice(0, 2).join(" ").replace(/\.$/, "")}${notes.length > 2 ? ` and ${notes.length - 2} more note(s)` : ""}` : ""}.`;
  });
}

export async function deleteCryptoItem(fd: FormData) {
  moduleForm("crypto");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SO", "ISSM", "ISSO"], "delete cryptographic uses");
    const cid = n(fd, "crypto_id");
    const row = get<{ name: string }>("SELECT name FROM crypto_items WHERE id = ? AND system_id = ?", cid, id);
    if (!row) throw new Error("Cryptographic use not found.");
    run("DELETE FROM crypto_items WHERE id = ?", cid);
    audit(u, "Deleted cryptographic use", { system: id, entity: "crypto", id: cid, details: { name: row.name } });
    return `${row.name} deleted. Mark a use Retired instead to keep its record.`;
  });
}

/** POA&M items (SC-13) for uses in service that call for one (see cryptoWeakness), one open item per use. */
export async function cryptoPoams(fd: FormData) {
  moduleForm("crypto");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, [...EDITOR_ROLES, "SCA"], "create POA&M items");
    const { list, check, today } = cryptoPicture(id);
    const bad = list.map((c) => ({ c, w: cryptoWeakness(c, today) })).filter((x) => x.w);
    if (!bad.length) throw new Error("No cryptographic use in service needs a POA&M item.");
    const rev = revFor(id);
    let made = 0, updated = 0;
    tx(() => {
      for (const { c, w } of bad) {
        const k = check.get(c.id)!;
        const weak = `Cryptography ${c.name}: ${w!.weakness}`.slice(0, 300);
        const desc = [`Source: ${CRYPTO_SOURCE}`, `Use: ${c.use}${c.module ? `; module ${c.module}` : ""}${c.cmvp_cert ? ` (CMVP ${c.cmvp_cert})` : ""}`, `Validation: ${c.validation || "Unknown"}`, `Algorithms: ${c.algorithms || "not recorded"}`, ...k.issues, ...k.warnings].join("\n");
        const severity = w!.severity, plan = w!.plan;
        const days = poamDays(remediationTimelines(), severity);
        const existing = openPoamByPrefix(id, CRYPTO_SOURCE, `Cryptography ${c.name}:`);
        if (existing) { run("UPDATE poam_items SET weakness = ?, description = ?, updated_at = datetime('now') WHERE id = ?", weak, desc, existing.id); updated++; continue; }
        run("INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, scheduled_completion, remediation_plan) VALUES (?,?,?,?,?,?,?,?)",
          id, withRev(rev, "sc-13"), weak, desc, CRYPTO_SOURCE, severity, icAddDays(today, days), plan);
        made++;
      }
    });
    audit(u, "Created POA&M items for cryptographic uses", { system: id, details: { created: made, updated } });
    return `${made} POA&M item(s) created, ${updated} refreshed (SC-13).`;
  });
}

export async function cryptoToAssessment(fd: FormData) {
  moduleForm("crypto");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SCA", "ISSM"], "record cryptographic inventory results as an assessment");
    const cid = withRev(revFor(id), "sc-13");
    if (!systemControls(id).some((r) => r.included && r.control_id === cid)) throw new Error("SC-13 is not selected for this system.");
    const r = cryptoPicture(id).result;
    if (!r) throw new Error("No cryptographic use is in service.");
    const aid = tx(() => {
      const a = Number(run("INSERT INTO assessments(system_id, name, kind, status, assessor_id, start_date, end_date, scope, methodology, control_ids) VALUES (?,?,?,?,?,date('now'),date('now'),?,?,?)",
        id, `Cryptographic inventory review ${new Date().toISOString().slice(0, 10)}`, "Continuous Monitoring", "In Progress", u.id,
        "Cryptographic uses in service recorded in the system's cryptographic inventory.",
        "Automated review of the cryptographic inventory. SC-13 is Satisfied when every use in service relies on FIPS-validated (FIPS 140-2 or 140-3) or NSA-approved cryptography and no module's CMVP certificate is revoked.",
        JSON.stringify([cid])).lastInsertRowid);
      run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding, severity, assessed_by) VALUES (?,?,?,?,?,?,?,?,?)",
        a, cid, "", r.result, "Examine", r.evidence, r.finding, r.severity, u.id);
      return a;
    });
    audit(u, "Recorded cryptographic inventory results as assessment", { system: id, entity: "assessment", id: aid });
    return `/systems/${id}/assess/${aid}?ok=${encodeURIComponent("Cryptographic inventory results recorded. Review, then mark the assessment Complete to update control status.")}`;
  });
}

/* ---------- Email reminders ---------- */

export async function saveReminderSettings(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const host = s(fd, "smtp_host");
    if (host && !/^[A-Za-z0-9.-]+$|^\[?[0-9a-fA-F:.]+\]?$/.test(host)) throw new Error("SMTP server: enter a host name or IP address.");
    const from = s(fd, "smtp_from");
    if (from && !validAddress(from)) throw new Error("From address is not valid.");
    const base = s(fd, "app_base_url").replace(/\/+$/, "");
    if (base && !/^https?:\/\/[^\s/]+/i.test(base)) throw new Error("Link address must start with https://.");
    const int = (k: string, lo: number, hi: number, d: number) => { const v = Number(s(fd, k)); return Number.isInteger(v) && v >= lo && v <= hi ? v : d; };
    const freq = isOneOf(REMINDER_FREQUENCIES, s(fd, "reminders_frequency")) ? s(fd, "reminders_frequency") : "Off";
    if (freq !== "Off" && (!host || !from)) throw new Error("Set the SMTP server and From address before turning reminders on.");
    const vals: Record<string, string> = {
      smtp_host: host, smtp_port: String(int("smtp_port", 1, 65535, 587)), smtp_security: ["starttls", "tls", "none"].includes(s(fd, "smtp_security")) ? s(fd, "smtp_security") : "starttls",
      smtp_user: s(fd, "smtp_user").slice(0, 200), smtp_from: from, smtp_verify: fd.get("smtp_verify") ? "1" : "0", app_base_url: base,
      reminders_frequency: freq, reminders_hour: String(int("reminders_hour", 0, 23, 7)), reminders_ato_days: String(int("reminders_ato_days", 1, 730, 180)), reminders_poam_days: String(int("reminders_poam_days", 0, 180, 14)),
    };
    for (const [k, v] of Object.entries(vals)) setSetting(k, v);
    audit(a, "Updated reminder settings", { details: { ...vals } });
    return freq === "Off" ? "Reminder settings saved. Scheduled reminders are off." : `Reminder settings saved. ${freq} digests go out after ${vals.reminders_hour}:00 server time${freq === "Weekly" ? " on Mondays" : ""}.`;
  });
}

export async function testReminderEmail(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const to = s(fd, "to") || a.email || "";
    if (!validAddress(to)) throw new Error("Enter an address to send the test to.");
    try { await sendReminderTest(to); } catch (e) { throw new Error(`Test email failed: ${msg(e)}`); }
    audit(a, "Sent test email", { details: { to } });
    return `Test email sent to ${to}.`;
  });
}

export async function runRemindersNow(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const r = await runReminders("Manual", a);
    if (!r.users) return "Nothing is due for anyone with an email address and a system role.";
    return `Reminders sent to ${r.sent} of ${r.users} user(s)${r.failed ? `; ${r.failed} failed (see the log)` : ""}.`;
  });
}

export async function saveMyNotifications(fd: FormData) {
  await handle(fd, async (u) => {
    const email = s(fd, "email");
    if (email && !validAddress(email)) throw new Error("Email address is not valid.");
    const on = fd.get("email_reminders") ? 1 : 0;
    run("UPDATE users SET email = ?, email_reminders = ? WHERE id = ?", email || null, on, u.id);
    audit(u, "Updated notification preferences", { details: { email: email || null, email_reminders: !!on } });
    return on ? (email ? "Saved. You will get reminder emails." : "Saved. Add an email address to get reminders.") : "Saved. You will not get reminder emails.";
  });
}

/* ---------- Single sign-on (OpenID Connect) ---------- */

export async function saveSsoSettings(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const issuer = s(fd, "oidc_issuer").replace(/\/+$/, "");
    if (issuer && !oidcAllowedUrl(issuer, oidcIsLoopback(issuer))) throw new Error("Issuer must be an https:// URL.");
    const base = s(fd, "app_base_url").replace(/\/+$/, "");
    if (base && !/^https?:\/\/[^\s/]+$/i.test(base)) throw new Error("App address must be like https://rmf.example.mil (no path).");
    const claim = s(fd, "oidc_match_claim") || "preferred_username";
    if (!/^[A-Za-z0-9_:.\/-]{1,100}$/.test(claim)) throw new Error("Claim name has characters that are not allowed.");
    const scope = s(fd, "oidc_scopes") || "openid profile email";
    if (!scope.split(/\s+/).includes("openid") || !/^[\x21-\x7e ]{1,300}$/.test(scope)) throw new Error("Scopes must include openid.");
    const groupsClaim = s(fd, "oidc_groups_claim") || "groups";
    if (!/^[A-Za-z0-9_:.\/-]{1,100}$/.test(groupsClaim)) throw new Error("Groups claim name has characters that are not allowed.");
    const groupMap = String(fd.get("oidc_group_map") ?? "").replace(/\r\n/g, "\n").slice(0, 20000);
    const parsedMap = parseGroupMap(groupMap, all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems"), SYSTEM_ROLES.map((r) => r.id), unitRefs());
    if (parsedMap.errors.length) throw new Error(`Group mapping: ${parsedMap.errors.slice(0, 3).join(" ")}`);
    if (fd.get("oidc_require_group") && !parsedMap.rules.length) throw new Error("Add at least one group mapping before requiring a mapped group.");
    const on = fd.get("oidc_enabled") === "1";
    const clientId = s(fd, "oidc_client_id").slice(0, 300);
    if (on && (!issuer || !clientId || !base)) throw new Error("Set the issuer, client ID and app address before turning single sign-on on.");
    const field = isOneOf(OIDC_MATCH_FIELDS, s(fd, "oidc_match_field")) ? s(fd, "oidc_match_field") : "username";
    const vals: Record<string, string> = {
      oidc_enabled: on ? "1" : "0", oidc_issuer: issuer, oidc_client_id: clientId, app_base_url: base,
      oidc_auth_method: ["client_secret_basic", "client_secret_post", "none"].includes(s(fd, "oidc_auth_method")) ? s(fd, "oidc_auth_method") : "client_secret_basic",
      oidc_scopes: scope, oidc_match_claim: claim, oidc_match_field: field,
      oidc_provision: fd.get("oidc_provision") && (field === "username" || field === "email") ? "1" : "0",
      oidc_required: fd.get("oidc_required") ? "1" : "0", oidc_label: s(fd, "oidc_label").slice(0, 60) || "Sign in with SSO",
      oidc_groups_claim: groupsClaim, oidc_group_map: groupMap, oidc_require_group: fd.get("oidc_require_group") ? "1" : "0",
    };
    for (const [k, v] of Object.entries(vals)) setSetting(k, v);
    audit(a, "Updated single sign-on settings", { details: vals });
    return on ? "Single sign-on settings saved and turned on. Sign in from a private window to try it before signing out here." : "Single sign-on settings saved. Sign-on is off.";
  });
}

export async function testSso(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    let r: Awaited<ReturnType<typeof testOidcIdp>>;
    try { r = await testOidcIdp(); } catch (e) { audit(a, "Tested single sign-on connection", { details: { ok: false, error: msg(e).slice(0, 300) } }); throw e; }
    audit(a, "Tested single sign-on connection", { details: { ok: true, issuer: r.issuer, keys: r.keys } });
    return `The IdP answered: issuer ${r.issuer}, ${r.keys} signing key(s)${r.algs.length ? `, algorithms ${r.algs.join(", ")}` : ""}.`;
  });
}

/* ---------- Drafting statements with a model server (off by default) ---------- */

export async function saveAiSettings(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const checked = checkAiUrl(s(fd, "ai_url"));
    if ("problem" in checked) throw new Error(checked.problem);
    const model = s(fd, "ai_model"), on = !!fd.get("ai_enabled");
    if (model && !checkModel(model)) throw new Error("The model name has characters that are not allowed.");
    if (on && (!checked.url || !model)) throw new Error("Give the model server address and the model name to turn drafting on.");
    setSetting("ai_enabled", on ? "1" : "0"); setSetting("ai_url", checked.url); setSetting("ai_model", model.trim()); setSetting("ai_verify", fd.get("ai_verify") ? "1" : "0");
    audit(a, "Updated AI drafting settings", { details: { enabled: on, url: checked.url, model: model.trim(), verify: !!fd.get("ai_verify") } });
    return on ? "Drafting with AI is on." : "Drafting settings saved. Drafting is off.";
  });
}

export async function testAiServer(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    let said: string;
    try { said = await testAi(); } catch (e) { audit(a, "Tested the AI model server", { details: { ok: false, error: msg(e).slice(0, 300) } }); throw e; }
    audit(a, "Tested the AI model server", { details: { ok: true } });
    return `The model server answered: "${said}".`;
  });
}

/* ---------- Directory (LDAP) sign-in and account sync (off by default) ---------- */

export async function saveLdapSettings(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const on = s(fd, "ldap_enabled") === "1", startTls = !!fd.get("ldap_starttls");
    const url = s(fd, "ldap_url"), bindDn = s(fd, "ldap_bind_dn"), baseDn = s(fd, "ldap_base_dn"), attr = s(fd, "ldap_user_attr") || "sAMAccountName";
    if (url) { const u = checkLdapUrl(url, startTls); if ("problem" in u) throw new Error(u.problem); }
    if (bindDn && !checkDn(bindDn)) throw new Error("The service account DN is not valid.");
    if (baseDn && !checkDn(baseDn)) throw new Error("The search base DN is not valid.");
    if (!checkAttr(attr)) throw new Error("The login name attribute is not a valid attribute name.");
    if (on && (!url || !bindDn || !baseDn)) throw new Error("Give the directory address, service account DN and search base to turn directory sign-in on.");
    const map = String(fd.get("ldap_group_map") ?? "").replace(/\r\n/g, "\n").trim().slice(0, 20000);
    // The same checks as single sign-on's: a mistyped rule would otherwise be dropped without a word at each sign-in, and
    // "only members of a mapped group" with no rules would let everyone in.
    const parsedMap = parseGroupMap(map, await q.all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems"), SYSTEM_ROLES.map((r) => r.id), unitRefs());
    if (parsedMap.errors.length) throw new Error(`Group mapping: ${parsedMap.errors.slice(0, 3).join(" ")}`);
    if (fd.get("ldap_require_group") && !parsedMap.rules.length) throw new Error("Add at least one group mapping before requiring a mapped group.");
    setSetting("ldap_enabled", on ? "1" : "0"); setSetting("ldap_url", url.replace(/\/+$/, "")); setSetting("ldap_starttls", startTls ? "1" : "0");
    setSetting("ldap_verify", fd.get("ldap_verify") ? "1" : "0"); setSetting("ldap_bind_dn", bindDn); setSetting("ldap_base_dn", baseDn); setSetting("ldap_user_attr", attr);
    setSetting("ldap_provision", fd.get("ldap_provision") ? "1" : "0"); setSetting("ldap_link", fd.get("ldap_link") ? "1" : "0");
    setSetting("ldap_group_map", map); setSetting("ldap_require_group", fd.get("ldap_require_group") ? "1" : "0");
    audit(a, "Updated directory sign-in settings", { details: { enabled: on, url, start_tls: startTls, verify: !!fd.get("ldap_verify"), bind_dn: bindDn, base_dn: baseDn, attr,
      provision: !!fd.get("ldap_provision"), link: !!fd.get("ldap_link"), group_rules: map.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).length, require_group: !!fd.get("ldap_require_group") } });
    return on ? "Directory sign-in is on." : "Directory settings saved. Directory sign-in is off.";
  });
}

export async function testLdapServer(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const probe = s(fd, "probe").slice(0, 200);
    let r: Awaited<ReturnType<typeof testLdap>>;
    try { r = await testLdap(probe); } catch (e) { audit(a, "Tested the directory connection", { details: { ok: false, error: msg(e).slice(0, 300) } }); throw e; }
    audit(a, "Tested the directory connection", { details: { ok: true, probe: probe || undefined, found: r.found ?? undefined } });
    return `The directory accepted the service account.${probe ? ` Looking up ${probe}: ${r.found}.` : ""}`;
  });
}

export async function syncLdapAccounts(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const r = await syncLinkedAccounts(a);
    return `Checked ${r.checked} directory-linked account(s). ${r.disabled.length ? `Disabled: ${r.disabled.join(", ")}.` : "None needed disabling."}`;
  });
}

/* ---------- eMASS REST API push ---------- */

export async function saveEmassSettings(fd: FormData) {
  moduleForm("emass");
  await handle(fd, async () => {
    const a = await requireAdmin();
    const url = s(fd, "emass_url").replace(/\/+$/, "").replace(/\/api$/i, "");
    if (url) {
      let p: URL;
      try { p = new URL(url); } catch { throw new Error("eMASS API address is not a URL."); }
      if (p.protocol !== "https:" && !(p.protocol === "http:" && ["localhost", "127.0.0.1"].includes(p.hostname))) throw new Error("eMASS API address must use https://.");
    }
    const uid = s(fd, "emass_user_uid");
    if (uid && !/^[A-Za-z0-9._@-]{1,100}$/.test(uid)) throw new Error("user-uid has characters that are not allowed.");
    setSetting("emass_url", url); setSetting("emass_user_uid", uid); setSetting("emass_verify", fd.get("emass_verify") ? "1" : "0");
    audit(a, "Updated eMASS API settings", { details: { url, user_uid: uid, verify: !!fd.get("emass_verify") } });
    return "eMASS API settings saved.";
  });
}

export async function testEmass(fd: FormData) {
  moduleForm("emass");
  await handle(fd, async () => {
    const a = await requireAdmin();
    let r: Awaited<ReturnType<typeof testEmassConnection>>;
    try { r = await testEmassConnection(); } catch (e) { audit(a, "Tested eMASS connection", { details: { ok: false, error: msg(e).slice(0, 300) } }); throw e; }
    audit(a, "Tested eMASS connection", { details: { ok: true, systems: r.systems } });
    return `eMASS answered. ${r.systems} RMF system(s) are visible to this API key.`;
  });
}

const EMASS_ROLES: RoleId[] = ["ISSM", "ISSO", "SO"];

export async function linkEmassSystem(fd: FormData) {
  moduleForm("emass");
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, EMASS_ROLES, "link the system to eMASS");
    const eid = n(fd, "emass_system_id");
    if (!s(fd, "emass_system_id")) {
      run("UPDATE systems SET emass_system_id = NULL WHERE id = ?", id);
      audit(u, "Unlinked eMASS system", { system: id });
      return "Unlinked from eMASS. Sync state on POA&M items is kept in case you link again.";
    }
    if (!Number.isInteger(eid) || eid <= 0) throw new Error("Enter the numeric eMASS system ID.");
    const other = get<{ name: string }>("SELECT name FROM systems WHERE emass_system_id = ? AND id <> ?", eid, id);
    if (other) throw new Error(`eMASS system ${eid} is already linked to ${other.name}.`);
    const match = (await emassSystems()).find((x) => x.systemId === eid);
    if (!match) throw new Error(`eMASS system ${eid} is not visible to this API key.`);
    run("UPDATE systems SET emass_system_id = ? WHERE id = ?", eid, id);
    audit(u, "Linked eMASS system", { system: id, details: { emass_system_id: eid, name: match.name } });
    return `Linked to eMASS system ${eid}: ${match.name}${match.acronym ? ` (${match.acronym})` : ""}.`;
  });
}

export async function pushEmassPoams(fd: FormData) {
  moduleForm("emass");
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, EMASS_ROLES, "push POA&M items to eMASS");
    const r = await pushPoamsToEmass(id, u);
    const parts = [`${r.created} created`, `${r.updated} updated`, `${r.milestones} milestone(s) sent`];
    if (r.blocked) parts.push(`${r.blocked} blocked by errors`);
    if (r.failures.length) throw new Error(`eMASS push finished with problems: ${parts.join(", ")}. ${r.failures.length} failed; first: ${r.failures[0].item} ${r.failures[0].error}`);
    return `POA&M items pushed to eMASS: ${parts.join(", ")}.`;
  });
}

export async function fetchEmassAps(fd: FormData) {
  moduleForm("emass");
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, [...EMASS_ROLES, "SCA"], "map assessment procedures");
    const n2 = await fetchEmassApMap(id);
    audit(u, "Fetched eMASS assessment procedures", { system: id, details: { ccis: n2 } });
    return n2 ? `Learned ${n2} CCI-to-assessment procedure pair(s) from the system's eMASS test results.` : "eMASS returned no test results for this system yet, so no pairs were learned. Import the instance's control/AP export instead.";
  });
}

export async function importEmassApCsv(fd: FormData) {
  moduleForm("emass");
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, [...EMASS_ROLES, "SCA"], "map assessment procedures");
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
    if (f.size > 20 * 1024 * 1024) throw new Error("The file is larger than 20 MB.");
    const { pairs, error } = emassApMapFromRows(readTable(f.name, Buffer.from(await f.arrayBuffer()), hasColumns(/^cci/i, /^(ap acronym|assessment procedure|ap|ap number)$/i)).rows);
    if (error) throw new Error(error);
    if (!pairs.length) throw new Error("No CCI and AP pairs found.");
    saveEmassApPairs(id, pairs, `CSV ${f.name.slice(0, 80)}`);
    audit(u, "Imported eMASS assessment procedure map", { system: id, details: { file: f.name, pairs: pairs.length } });
    return `${pairs.length} CCI-to-assessment procedure pair(s) imported.`;
  });
}

export async function pushEmassTests(fd: FormData) {
  moduleForm("emass");
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, ["SCA", "ISSM"], "push test results to eMASS");
    const aid = n(fd, "assessment_id") || undefined;
    const r = await pushTestsToEmass(id, u, aid);
    if (!r.sent) return "Nothing new to send: every mapped result is already in eMASS.";
    if (r.failures.length) throw new Error(`${r.ok} of ${r.sent} test result(s) accepted. ${r.failures.length} failed; first: ${r.failures[0].ap} ${r.failures[0].error}`);
    return `${r.ok} test result(s) sent to eMASS.`;
  });
}

export async function saveEmassSlcmDefaults(fd: FormData) {
  moduleForm("emass");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, EMASS_ROLES, "set eMASS continuous monitoring defaults");
    const t = (k: string, n = 2000) => s(fd, k).slice(0, n);
    const v = {
      responsible: t("responsible"), criticality: t("criticality"), reporting: t("reporting"), tracking: t("tracking"), comments: t("comments", 4000),
      frequency: isOneOf(SLCM_FREQUENCIES, s(fd, "frequency")) ? s(fd, "frequency") : "",
      method: isOneOf(SLCM_METHODS, s(fd, "method")) ? s(fd, "method") : "",
    };
    saveEmassSlcm(id, v);
    audit(u, "Updated eMASS continuous monitoring defaults", { system: id, details: v });
    return "Continuous monitoring defaults saved.";
  });
}

export async function pushEmassControls(fd: FormData) {
  moduleForm("emass");
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, EMASS_ROLES, "push the implementation plan to eMASS");
    const r = await pushControlsToEmass(id, u);
    if (!r.sent) return "Nothing new to send: every ready control is already in eMASS unchanged.";
    if (r.failures.length) throw new Error(`${r.ok} of ${r.sent} control(s) accepted. ${r.failures.length} failed; first: ${r.failures[0].item} ${r.failures[0].error}`);
    return `Implementation plan sent to eMASS for ${r.ok} control(s).`;
  });
}

/* ---------- Recurring reviews (annual tests, plan reviews, training checks) ---------- */

const REVIEW_SOURCE = "Recurring review";
const today10 = () => new Date().toISOString().slice(0, 10);

export async function addStandardReviews(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "set up recurring reviews");
    const selected = new Set(systemControls(id).filter((r) => r.included).map((r) => bareId(r.control_id)));
    const tracked = new Set(all<{ template_key: string }>("SELECT template_key FROM recurring_reviews WHERE system_id = ? AND template_key IS NOT NULL", id).map((r) => r.template_key));
    const add = suggestedReviewTemplates(selected, tracked);
    if (!add.length) throw new Error("Every standard activity for this system's selected controls is already tracked.");
    tx(() => { for (const t of add) run("INSERT INTO recurring_reviews(system_id, template_key, title, control_id, months, owner_role, notes) VALUES (?,?,?,?,?,?,?)", id, t.key, t.title, t.control, t.months, t.owner, t.basis); });
    startTask(id, "M-2", u.id);
    audit(u, "Added standard recurring reviews", { system: id, entity: "review", details: add.map((t) => t.key) });
    return `${add.length} activities added. Record when each was last done so the due dates are right; until then they show as overdue.`;
  });
}

export async function saveReview(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit recurring reviews");
    const rid = n(fd, "review_id");
    if (rid && !get("SELECT 1 AS x FROM recurring_reviews WHERE id = ? AND system_id = ?", rid, id)) throw new Error("Activity not found.");
    const title = s(fd, "title").slice(0, 200);
    if (!title) throw new Error("Give the activity a name.");
    const months = n(fd, "months");
    if (!Number.isInteger(months) || months < 1 || months > 60) throw new Error("Frequency must be 1 to 60 months.");
    const role = (SYSTEM_ROLES.map((r) => r.id) as string[]).includes(s(fd, "owner_role")) ? s(fd, "owner_role") : "ISSO";
    const ctl = s(fd, "control_id") ? bareId(cidFor(id, s(fd, "control_id"))) : null;
    if (ctl && !get("SELECT 1 AS x FROM controls WHERE id = ?", withRev(revFor(id), ctl))) throw new Error(`Control ${s(fd, "control_id")} is not in this system's catalog.`);
    let first: string | null;
    try { first = isoDate(s(fd, "first_due")); } catch { throw new Error("First due: enter a date."); }
    const vals = [title, ctl, months, role, first, fd.get("active") ? 1 : 0, s(fd, "notes").slice(0, 2000)];
    if (rid) run("UPDATE recurring_reviews SET title = ?, control_id = ?, months = ?, owner_role = ?, first_due = ?, active = ?, notes = ? WHERE id = ?", ...vals, rid);
    else run("INSERT INTO recurring_reviews(system_id, title, control_id, months, owner_role, first_due, active, notes) VALUES (?,?,?,?,?,?,?,?)", id, ...vals);
    audit(u, rid ? "Updated recurring review" : "Added recurring review", { system: id, entity: "review", id: rid || undefined, details: { title, months, control: ctl } });
    return rid ? withParam(`/systems/${id}/reviews`, "ok", `${title} saved.`) : `${title} added.`;
  });
}

export async function deleteReview(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["ISSM", "ISSO", "SO"], "delete recurring reviews");
    const r = get<{ id: number; title: string }>("SELECT id, title FROM recurring_reviews WHERE id = ? AND system_id = ?", n(fd, "review_id"), id);
    if (!r) throw new Error("Activity not found.");
    run("DELETE FROM recurring_reviews WHERE id = ?", r.id);
    audit(u, "Deleted recurring review", { system: id, entity: "review", id: r.id, details: { title: r.title } });
    return `${r.title} and its history deleted. To stop tracking it but keep the history, pause it instead.`;
  });
}

export async function recordReview(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, [...EDITOR_ROLES, "SCA"], "record a recurring review");
    const r = get<{ id: number; title: string; control_id: string | null; last_done: string | null }>("SELECT id, title, control_id, last_done FROM recurring_reviews WHERE id = ? AND system_id = ?", n(fd, "review_id"), id);
    if (!r) throw new Error("Activity not found.");
    let done: string | null;
    try { done = isoDate(s(fd, "done_on")); } catch { throw new Error("Date done: enter a date."); }
    if (!done) throw new Error("Enter the date it was done.");
    if (done > today10()) throw new Error("The date done cannot be in the future.");
    const outcome = isOneOf(REVIEW_OUTCOMES, s(fd, "outcome")) ? s(fd, "outcome") : "Completed";
    const summary = s(fd, "summary").slice(0, 4000);
    if (outcome !== "Completed" && !summary) throw new Error("Describe the findings or why it was not completed.");
    let art: number | null = n(fd, "artifact_id") || null;
    if (art && !get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", art, id)) art = null;
    const makePoam = !!fd.get("make_poam") && outcome !== "Completed";
    const res = tx(() => {
      let poam: number | null = null;
      if (makePoam) poam = Number(run("INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, scheduled_completion) VALUES (?,?,?,?,?,?,?)",
        id, r.control_id ? withRev(revFor(id), r.control_id) : null, `${r.title}: ${outcome.toLowerCase()} ${done}`.slice(0, 300), summary, REVIEW_SOURCE, "Moderate", addReviewMonths(today10(), 3)).lastInsertRowid);
      const ev = Number(run("INSERT INTO review_events(review_id, done_on, outcome, summary, artifact_id, poam_id, recorded_by) VALUES (?,?,?,?,?,?,?)", r.id, done, outcome, summary, art, poam, u.id).lastInsertRowid);
      // "Not completed" does not reset the clock: the activity is still owed.
      if (outcome !== "Not completed" && (!r.last_done || done > r.last_done)) run("UPDATE recurring_reviews SET last_done = ? WHERE id = ?", done, r.id);
      return { ev, poam };
    });
    audit(u, "Recorded recurring review", { system: id, entity: "review", id: r.id, details: { title: r.title, done, outcome, artifact: art, poam: res.poam } });
    return withParam(`/systems/${id}/reviews`, "ok", `${r.title} recorded as ${outcome.toLowerCase()} on ${done}${res.poam ? `; POA&M item #${res.poam} opened` : ""}.`);
  });
}

export async function importFromEmass(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, EMASS_ROLES, "import from eMASS");
    const what = s(fd, "what");
    const back = `/systems/${id}/emass`;
    if (what === "profile") {
      const n2 = await importEmassProfile(id, u, fd.getAll("field").map(String));
      return withParam(back, "ok", `${n2} system profile field(s) imported from eMASS.`);
    }
    if (what === "controls") {
      const mode = s(fd, "mode") === "overwrite" ? "overwrite" : "fill";
      const n2 = await importEmassControls(id, u, mode);
      return withParam(back, "ok", `Control details imported for ${n2} control(s) (${mode === "fill" ? "empty fields only" : "eMASS values replaced local ones"}).`);
    }
    if (what === "poams") {
      const r = await importEmassPoams(id, u);
      return withParam(back, "ok", `${r.imported} POA&M item(s) imported with their milestones${r.linked ? `, ${r.linked} linked to items already here` : ""}. They are linked to eMASS, so later pushes update them.`);
    }
    throw new Error("Unknown import.");
  });
}

export async function emassBaseline(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, EMASS_ROLES, "sync the hardware and software baseline with eMASS");
    const back = `/systems/${id}/emass?baseline=1`;
    if (s(fd, "op") === "import") {
      const n2 = await importEmassBaseline(id, u);
      return withParam(back, "ok", `${n2} eMASS asset(s) added to the inventory, linked to eMASS.`);
    }
    const r = await pushBaselineToEmass(id, u);
    if (r.failures.length) throw new Error(`${r.created} created, ${r.updated} updated; ${r.failures.length} failed. First: ${r.failures[0].item}: ${r.failures[0].error}`);
    return withParam(back, "ok", `Baseline pushed to eMASS: ${r.created} asset(s) created, ${r.updated} updated.`);
  });
}

export async function uploadEmassExport(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, [...EMASS_ROLES, "SCA"], "import eMASS exports");
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose an eMASS export workbook (.xlsx).");
    if (!/\.xlsx$/i.test(f.name)) throw new Error("Choose the .xlsx file eMASS exported. Older .xls files must be saved as .xlsx first.");
    if (f.size > 30 * 1024 * 1024) throw new Error("The workbook is larger than 30 MB.");
    const r = readEmassExport(id, u, f.name, Buffer.from(await f.arrayBuffer()), (pairs, source) => saveEmassApPairs(id, pairs, source));
    if (r.kind === "ap") return withParam(`/systems/${id}/emass`, "ok", `${r.pairs} CCI-to-assessment procedure pair(s) imported from the test result export.`);
    return `/systems/${id}/emass?file=${r.id}`;
  });
}

export async function applyEmassExport(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, [...EMASS_ROLES, "SCA"], "import eMASS exports");
    const imp = storedEmassImport(id, n(fd, "file_id"), u.id);
    if (!imp) throw new Error("That upload has expired or was already imported. Upload the file again.");
    const mode = s(fd, "mode") === "overwrite" ? "overwrite" : "fill";
    const r = applyEmassFileImport(imp, u, mode);
    const back = `/systems/${id}/emass`;
    if ("controls" in r) return withParam(back, "ok", `Control details imported from ${imp.filename} for ${r.controls} control(s).`);
    return withParam(back, "ok", `${r.imported} POA&M item(s) imported from ${imp.filename}${r.linked ? `, ${r.linked} linked to items already here` : ""}. They keep eMASS's POA&M ID, so a later push through the API updates them.`);
  });
}

/* ---------- OSCAL SSP import ---------- */

export async function uploadOscalSsp(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd); editor(u, id, "import an OSCAL SSP");
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose an OSCAL SSP (.json).");
    if (!/\.json$/i.test(f.name)) throw new Error("Choose the SSP in OSCAL JSON. XML and YAML need converting to JSON first.");
    if (f.size > 50 * 1024 * 1024) throw new Error("The file is larger than 50 MB.");
    const fid = readOscalSspUpload(id, u, f.name, Buffer.from(await f.arrayBuffer()));
    return `/systems/${id}/implement?oscal=${fid}`;
  });
}

export async function applyOscalSsp(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "import an OSCAL SSP");
    const imp = storedOscalSsp(id, n(fd, "file_id"), u.id);
    if (!imp) throw new Error("That upload has expired or was already imported. Upload the file again.");
    const mode = s(fd, "mode") === "overwrite" ? "overwrite" : "fill";
    const r = applyOscalSspImport(id, imp, u, mode, { addControls: !!fd.get("add_controls"), profile: !!fd.get("profile") });
    startTask(id, "I-1", u.id);
    return withParam(`/systems/${id}/implement`, "ok", `OSCAL SSP imported from ${imp.filename}: ${r.updated} control(s) updated, ${r.added} selected and filled${r.profile ? `, ${r.profile} system field(s) filled` : ""}.`);
  });
}

/* ---------- OSCAL POA&M and assessment results import (docs/GRC-SYNC-DESIGN.md) ---------- */

export async function uploadOscalResults(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd); assertOscalImporter(u, id);
    const kind = s(fd, "kind") === "ar" ? "ar" : "poam";
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error(kind === "poam" ? "Choose an OSCAL POA&M (.json)." : "Choose OSCAL assessment results (.json).");
    if (!/\.json$/i.test(f.name)) throw new Error("Choose the file in OSCAL JSON. XML and YAML need converting to JSON first.");
    if (f.size > 50 * 1024 * 1024) throw new Error("The file is larger than 50 MB.");
    const fid = readResultsUpload(id, u, kind, f.name, Buffer.from(await f.arrayBuffer()), s(fd, "source"));
    return `/systems/${id}/${kind === "poam" ? "poam" : "assess"}?oimp=${fid}`;
  });
}

export async function savePoamOwner(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd);
    setPoamRecordOwner(u, id, s(fd, "owner"));
    return s(fd, "owner") ? `The POA&M is now owned by ${s(fd, "owner")}: items imported from it are read-only here, and its imports are applied as the record.` : "RAMP owns this system's POA&M.";
  });
}

export async function applyOscalPoam(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertOscalImporter(u, id);
    const imp = storedOscalPoam(id, n(fd, "file_id"), u.id);
    if (!imp) throw new Error("That upload has expired or was already imported. Upload the file again.");
    const mode = s(fd, "mode") === "overwrite" ? "overwrite" : "fill";
    const r = applyOscalPoamPlan(id, imp, u, mode, { includeClosed: !!fd.get("include_closed") });
    const parts = [`${r.imported} imported`, `${r.updated} updated`, r.statusSet ? `${r.statusSet} status change(s)` : "", r.closures ? `${r.closures} closure request(s) waiting for validation` : "",
      r.skippedClosed ? `${r.skippedClosed} closed item(s) left out` : "", r.notApplied ? `${r.notApplied} risk acceptance(s) not applied (decide them in RAMP)` : "",
      r.severityKept ? `${r.severityKept} lower severity(ies) not applied (the ISSM or AO lowers a severity that needs closure validation)` : ""].filter(Boolean);
    return withParam(`/systems/${id}/poam`, "ok", `OSCAL POA&M from ${imp.source} (${imp.filename}): ${parts.join(", ")}.`);
  });
}

/* GRC tool exports (CSV, Excel, JSON) through a column mapping: same plan and apply as OSCAL. */

export async function uploadGrcExport(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd); assertOscalImporter(u, id);
    const kind = grcKindOf(s(fd, "kind"));
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose the export (.csv, .xlsx or .json).");
    if (!/\.(csv|tsv|txt|xlsx|json|jsonl|ndjson)$/i.test(f.name)) throw new Error("Choose a .csv, .tsv, .xlsx or .json export. Save older .xls workbooks as .xlsx first.");
    if (f.size > 50 * 1024 * 1024) throw new Error("The file is larger than 50 MB.");
    const fid = readMappedUpload(id, u, kind, f.name, Buffer.from(await f.arrayBuffer()), s(fd, "source"));
    return `/systems/${id}/${grcPageFor(kind)}?mimp=${fid}`;
  });
}

export async function saveGrcMapping(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd);
    const imp = storedMapped(id, n(fd, "file_id"), u.id);
    if (!imp) throw new Error("That upload has expired or was already imported. Upload the file again.");
    const input: Record<string, string> = {};
    for (const [k, v] of fd.entries()) if (k.startsWith("map_") && typeof v === "string") input[k.slice(4)] = v;
    saveGrcColumnMapping(u, id, imp, input);
    return `/systems/${id}/${grcPageFor(imp.kind)}?mimp=${imp.id}&ok=${encodeURIComponent(`Column mapping saved for ${imp.source}. Review the plan below.`)}`;
  });
}

/* Read-only ServiceNow Table API pulls: the rows go through the same column mapping and plan. */

export async function saveGrcPull(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd), kind = grcKindOf(s(fd, "kind"));
    const src = saveGrcPullSettings(u, id, kind, s(fd, "source"), { instance: s(fd, "instance"), username: s(fd, "username"), passwordEnv: s(fd, "password_env"), table: s(fd, "table"), query: s(fd, "query"), fields: s(fd, "fields") });
    return `Pull settings saved for ${src}. Use Pull now to read the records.`;
  });
}

export async function runGrcPull(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd), kind = grcKindOf(s(fd, "kind"));
    if (s(fd, "op") === "remove") { deleteGrcPullSettings(u, id, kind, s(fd, "source")); return "Pull settings removed."; }
    const fid = await runGrcPullNow(u, id, kind, s(fd, "source"));
    return `/systems/${id}/${grcPageFor(kind)}?mimp=${fid}`;
  });
}

export async function applyMappedControls(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertOscalImporter(u, id);
    const m = storedMapped(id, n(fd, "file_id"), u.id);
    const imp = m ? asSspImport(id, m) : null;
    if (!imp) throw new Error("That upload has expired, was already imported, or has no saved column mapping. Upload the file again.");
    const mode = s(fd, "mode") === "overwrite" ? "overwrite" : "fill";
    const r = applyOscalSspImport(id, imp, u, mode, { addControls: !!fd.get("add_controls"), profile: false, auditAction: "Imported GRC control implementations", source: m!.source });
    startTask(id, "I-1", u.id);
    return withParam(`/systems/${id}/implement`, "ok", `${m!.source} control implementations (${imp.filename}): ${r.updated} control(s) updated, ${r.added} selected and filled.`);
  });
}

export async function applyMappedPoam(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertOscalImporter(u, id);
    const m = storedMapped(id, n(fd, "file_id"), u.id);
    const imp = m ? asPoamImport(id, m) : null;
    if (!imp) throw new Error("That upload has expired, was already imported, or has no saved column mapping. Upload the file again.");
    const mode = s(fd, "mode") === "overwrite" ? "overwrite" : "fill";
    const r = applyOscalPoamPlan(id, imp, u, mode, { includeClosed: !!fd.get("include_closed") });
    const parts = [`${r.imported} imported`, `${r.updated} updated`, r.statusSet ? `${r.statusSet} status change(s)` : "", r.closures ? `${r.closures} closure request(s) waiting for validation` : "",
      r.skippedClosed ? `${r.skippedClosed} closed item(s) left out` : "", r.notApplied ? `${r.notApplied} risk acceptance(s) not applied (decide them in RAMP)` : "",
      r.severityKept ? `${r.severityKept} lower severity(ies) not applied (the ISSM or AO lowers a severity that needs closure validation)` : ""].filter(Boolean);
    return withParam(`/systems/${id}/poam`, "ok", `${imp.source} export (${imp.filename}): ${parts.join(", ")}.`);
  });
}

export async function applyMappedAr(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertOscalImporter(u, id);
    const m = storedMapped(id, n(fd, "file_id"), u.id);
    const imp = m ? asArImport(id, m) : null;
    if (!imp) throw new Error("That upload has expired, was already imported, or has no saved column mapping. Upload the file again.");
    const r = applyOscalArPlan(id, imp, u, s(fd, "kind"));
    return withParam(`/systems/${id}/assess`, "ok", `${imp.source} export (${imp.filename}): ${r.created} assessment(s) created, ${r.updated} updated, ${r.results} result(s) recorded. They are In Progress: review them, then mark each Complete to update control status.`);
  });
}

export async function applyOscalAr(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); assertOscalImporter(u, id);
    const imp = storedOscalAr(id, n(fd, "file_id"), u.id);
    if (!imp) throw new Error("That upload has expired or was already imported. Upload the file again.");
    const r = applyOscalArPlan(id, imp, u, s(fd, "kind"));
    return withParam(`/systems/${id}/assess`, "ok", `OSCAL assessment results from ${imp.source} (${imp.filename}): ${r.created} assessment(s) created, ${r.updated} updated, ${r.results} result(s) recorded. They are In Progress: review them, then mark each Complete to update control status.`);
  });
}

/* ---------- IAVM notices ---------- */

export async function importIavmNotices(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    if (s(fd, "op") === "clear") {
      run("DELETE FROM iavm_notices");
      audit(a, "Cleared IAVM notices");
      return "IAVM notices cleared. Remediation dates now come from the CAT windows only.";
    }
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose the exported IAVM notice list (CSV or Excel).");
    if (f.size > 20 * 1024 * 1024) throw new Error("The file is larger than 20 MB.");
    const { rows } = readTable(f.name, Buffer.from(await f.arrayBuffer()), hasColumns(/iav/i, /compliance|due date|suspense/i));
    const { notices, errors } = iavmNoticesFromRows(rows);
    if (!notices.length) throw new Error(errors[0] ?? "No IAVM notices found.");
    const r = saveIavmNotices(notices, f.name.slice(0, 120));
    audit(a, "Imported IAVM notices", { details: { file: f.name, added: r.added, updated: r.updated, errors: errors.slice(0, 20) } });
    return `IAVM notices imported: ${r.added} added, ${r.updated} updated${errors.length ? `; ${errors.length} row(s) skipped: ${errors.slice(0, 2).join(" ").replace(/.$/, "")}` : ""}.`;
  });
}

/* ---------- Backups ---------- */

export async function saveBackupSettings(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const dir = s(fd, "backup_dir");
    if (dir && !path.isAbsolute(dir)) throw new Error("Backup folder must be an absolute path on the server, for example D:\\RMF-Backups or /var/backups/rmf.");
    if (dir) {
      try { fs.mkdirSync(dir, { recursive: true }); const probe = path.join(dir, ".rmf-write-test"); fs.writeFileSync(probe, "ok"); fs.rmSync(probe); }
      catch (e) { throw new Error(`The server cannot write to ${dir}: ${msg(e)}`); }
    }
    const freq = isOneOf(REMINDER_FREQUENCIES, s(fd, "backup_frequency")) ? s(fd, "backup_frequency") : "Off";
    const keep = Math.min(365, Math.max(1, Math.floor(n(fd, "backup_keep")) || 14));
    const hour = Math.min(23, Math.max(0, Math.floor(n(fd, "backup_hour")) || 0));
    setSetting("backup_dir", dir); setSetting("backup_frequency", freq); setSetting("backup_keep", String(keep)); setSetting("backup_hour", String(hour));
    audit(a, "Updated backup settings", { details: { dir: dir || "(default)", freq, keep, hour } });
    return freq === "Off" ? "Backup settings saved. Scheduled backups are off." : `Backup settings saved. ${freq} backups after ${hour}:00 server time, keeping the newest ${keep}.`;
  });
}

export async function backupNow(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    try { return `Backup created: ${runBackupNow("Manual", a)}.`; } catch (e) { throw new Error(`Backup failed: ${msg(e)}`); }
  });
}

/* ---------- Audit forwarding (syslog / SIEM) ---------- */

export async function saveSyslogSettings(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const before = syslogConfig();
    const enabled = fd.get("syslog_enabled") === "on";
    const host = s(fd, "syslog_host");
    const transport = isOneOf(SYSLOG_TRANSPORTS, s(fd, "syslog_transport")) ? s(fd, "syslog_transport") as (typeof SYSLOG_TRANSPORTS)[number] : "tls";
    const format = isOneOf(SYSLOG_FORMATS, s(fd, "syslog_format")) ? s(fd, "syslog_format") : "rfc5424";
    const facility = SYSLOG_FACILITIES.some((f) => f.id === n(fd, "syslog_facility")) ? n(fd, "syslog_facility") : 13;
    const port = s(fd, "syslog_port") ? Math.floor(n(fd, "syslog_port")) : SYSLOG_PORTS[transport];
    if (!(port > 0 && port < 65536)) throw new Error("The syslog port must be between 1 and 65535.");
    const ca = String(fd.get("syslog_ca") ?? "").trim();
    if (ca && !/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(ca)) throw new Error("The CA certificate must be PEM text (-----BEGIN CERTIFICATE----- …).");
    if (enabled) { const p = syslogHostProblem(host); if (p) throw new Error(p); }
    const dest = `${transport}://${host}:${port}`;
    const changedDest = dest !== `${before.transport}://${before.host}:${before.port}`;
    // A new destination starts from now unless the administrator asks for the existing log too.
    if (enabled && (changedDest || !before.enabled)) {
      const from = fd.get("syslog_send_existing") === "on" ? 0 : (get<{ id: number }>("SELECT MAX(id) AS id FROM audit_log")?.id ?? 0);
      setSetting("syslog_cursor", String(from));
      setSetting("syslog_state", "");
    }
    setSetting("syslog_enabled", enabled ? "1" : "0"); setSetting("syslog_host", host); setSetting("syslog_port", String(port));
    setSetting("syslog_transport", transport); setSetting("syslog_format", format); setSetting("syslog_facility", String(facility)); setSetting("syslog_ca", ca);
    audit(a, "Updated audit forwarding settings", { details: { enabled, destination: dest, format, facility, custom_ca: !!ca, send_existing: fd.get("syslog_send_existing") === "on" } });
    if (!enabled) return "Audit forwarding is off.";
    const r = await forwardPending();
    if (r.error) throw new Error(`Settings saved, but sending failed: ${r.error}. Entries are kept and will be sent, in order, once this is fixed.`);
    return `Audit forwarding to ${dest} is on. ${r.sent} entr${r.sent === 1 ? "y" : "ies"} sent.${transport === "udp" ? " UDP gives no delivery confirmation; use TLS where the collector supports it." : ""}`;
  });
}

export async function syslogTestMessage(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const c = syslogConfig();
    try { await sendSyslogTest(a); } catch (e) { audit(a, "Syslog test failed", { details: { host: c.host, port: c.port, transport: c.transport, error: msg(e) } }); throw new Error(`Test message failed: ${msg(e)}`); }
    audit(a, "Sent syslog test message", { details: { host: c.host, port: c.port, transport: c.transport, format: c.format } });
    return `Test message sent to ${c.host}:${c.port} over ${c.transport.toUpperCase()}${c.transport === "udp" ? " (UDP cannot confirm receipt; check the collector)" : ""}.`;
  });
}

export async function syslogSendNow(fd: FormData) {
  await handle(fd, async () => {
    await requireAdmin();
    const r = await forwardPending();
    if (r.error) throw new Error(`Sending failed: ${r.error}`);
    return `${r.sent} entr${r.sent === 1 ? "y" : "ies"} sent.`;
  });
}

/* ---------- Audit retention (AU-11) ---------- */

export async function saveAuditRetention(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const keepAll = fd.get("audit_keep_all") === "on";
    const days = Math.floor(n(fd, "audit_retention_days"));
    if (!keepAll && !(days >= RETENTION_MIN_DAYS && days <= RETENTION_MAX_DAYS)) throw new Error(`Keep audit records between ${RETENTION_MIN_DAYS} and ${RETENTION_MAX_DAYS} days, or keep everything.`);
    const dir = s(fd, "audit_archive_dir");
    if (dir && !path.isAbsolute(dir)) throw new Error("The archive folder must be an absolute path on the server.");
    if (dir) {
      try { fs.mkdirSync(dir, { recursive: true }); const probe = path.join(dir, ".rmf-write-test"); fs.writeFileSync(probe, "ok"); fs.rmSync(probe); }
      catch (e) { throw new Error(`The server cannot write to ${dir}: ${msg(e)}`); }
    }
    setSetting("audit_retention_days", keepAll ? "" : String(days)); setSetting("audit_archive_dir", dir);
    audit(a, "Updated audit retention settings", { details: { retention_days: keepAll ? "keep everything" : days, archive_dir: dir || "(default)" } });
    return keepAll ? "Audit records are kept in the database indefinitely." : `Audit records older than ${days} days will be archived daily after 01:00 server time.`;
  });
}

export async function archiveAuditNow(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    try { return runArchive("Manual", a); } catch (e) { throw new Error(`Archiving failed: ${msg(e)}`); }
  });
}

/* ---------- Account management (AC-2) ---------- */

export async function saveAccountSettings(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const off = fd.get("inactive_off") === "on";
    const days = Math.floor(n(fd, "inactive_days"));
    if (!off && !(days >= INACTIVE_MIN_DAYS && days <= INACTIVE_MAX_DAYS)) throw new Error(`Disable inactive accounts after ${INACTIVE_MIN_DAYS} to ${INACTIVE_MAX_DAYS} days, or turn it off.`);
    const months = n(fd, "account_review_months");
    if (!(REVIEW_MONTHS as readonly number[]).includes(months)) throw new Error("Choose a review frequency.");
    setSetting("inactive_days", off ? "" : String(days)); setSetting("account_review_months", String(months));
    audit(a, "Updated account management settings", { details: { inactive_days: off ? "off" : days, review_months: months } });
    if (off) return `Inactive accounts are not disabled automatically. Account reviews are due every ${months} month${months === 1 ? "" : "s"}.`;
    const done = runInactivity("Manual", a);
    return `Accounts with no activity for ${days} days are disabled daily.${done.length ? ` ${done.length} disabled now: ${done.map((u) => u.username).join(", ")}.` : ""} Account reviews are due every ${months} month${months === 1 ? "" : "s"}.`;
  });
}

export async function submitAccountReview(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const decisions = new Map<number, { decision: string; note: string }>();
    for (const [k, v] of fd.entries()) {
      const m = /^d_(\d+)$/.exec(k);
      if (m) decisions.set(Number(m[1]), { decision: String(v), note: s(fd, `n_${m[1]}`) });
    }
    const r = submitReview(a, decisions, s(fd, "review_notes"));
    return `Account review recorded: ${r.accounts} account${r.accounts === 1 ? "" : "s"} reviewed, ${r.disabled} disabled.`;
  });
}

/* ---------- Sessions (AC-11, AC-12) ---------- */

export async function saveSessionSettings(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const idle = Math.floor(n(fd, "session_idle_minutes")), hours = Math.floor(n(fd, "session_max_hours"));
    if (!(idle >= SESSION_IDLE_MIN && idle <= SESSION_IDLE_MAX)) throw new Error(`Idle lock must be ${SESSION_IDLE_MIN} to ${SESSION_IDLE_MAX} minutes.`);
    if (!(hours >= SESSION_HOURS_MIN && hours <= SESSION_HOURS_MAX)) throw new Error(`The session limit must be ${SESSION_HOURS_MIN} to ${SESSION_HOURS_MAX} hours.`);
    setSetting("session_idle_minutes", String(idle)); setSetting("session_max_hours", String(hours));
    audit(a, "Updated session settings", { details: { idle_minutes: idle, max_hours: hours } });
    return `Sessions lock after ${idle} minutes idle and end after ${hours} hour${hours === 1 ? "" : "s"}.`;
  });
}

export async function endSessions(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const forUser = n(fd, "all_for_user");
    if (forUser) {
      const target = get<{ username: string }>("SELECT username FROM users WHERE id = ?", forUser);
      if (!target) throw new Error("User not found.");
      const c = Number(run("DELETE FROM sessions WHERE user_id = ?", forUser).changes);
      audit(a, "Ended user sessions", { entity: "user", id: target.username, details: { sessions: c } });
      return `Ended ${c} session${c === 1 ? "" : "s"} for ${target.username}.`;
    }
    const row = get<{ username: string; user_id: number }>("SELECT u.username, s.user_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.rowid = ?", n(fd, "session"));
    if (!row) throw new Error("That session has already ended.");
    run("DELETE FROM sessions WHERE rowid = ?", n(fd, "session"));
    audit(a, "Ended a session", { entity: "user", id: row.username });
    return `Ended a session for ${row.username}.`;
  });
}

/* ---------- Sign-in notices (AC-8, AC-9) ---------- */

export async function dismissLoginNotice() {
  await dismissSessionNotice();
  revalidatePath("/", "layout");
}

export async function saveLoginBanner(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const mode = s(fd, "login_banner_mode");
    if (!isOneOf(LOGIN_BANNER_MODES, mode)) throw new Error("Choose a banner.");
    const text = String(fd.get("login_banner_text") ?? "").replace(/\r\n/g, "\n").trim();
    if (mode === "custom" && text.length < 20) throw new Error("Enter the custom banner text (at least 20 characters).");
    if (text.length > LOGIN_BANNER_MAX) throw new Error(`The banner is limited to ${LOGIN_BANNER_MAX} characters.`);
    setSetting("login_banner_mode", mode);
    if (mode === "custom") setSetting("login_banner_text", text);
    const b = loginBanner();
    audit(a, "Updated sign-in banner", { details: { mode, banner: b.id, chars: b.text.length } });
    return `Sign-in banner saved (${mode === "dod" ? "DoD Notice and Consent Banner" : mode === "custom" ? "custom text" : "generic notice"}). Users agree to it at their next sign-in.`;
  });
}

/* ---------- Separation of duties (AC-5) ---------- */

export async function decidePoamClosure(fd: FormData) {
  await handle(fd, (u) => {
    const op = s(fd, "op");
    if (op === "withdraw") { withdrawClosure(u, n(fd, "closure_id")); return "Closure request withdrawn."; }
    if (op !== "approve" && op !== "reject") throw new Error("Choose validate or reject.");
    decideClosure(u, n(fd, "closure_id"), op, s(fd, "decision_note"));
    return op === "approve" ? "Closure validated: the item is closed." : "Closure rejected: the item stays open.";
  });
}

export async function saveSodSettings(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const scope = s(fd, "sod_poam_closure");
    if (!isOneOf(CLOSURE_SCOPES, scope)) throw new Error("Choose which closures need validation.");
    const reviews = fd.get("sod_reviews") === "on";
    const reason = s(fd, "sod_reason");
    if ((!reviews || scope === "off") && reason.length < 10) throw new Error("Turning a separation-of-duties check off needs a reason (for the audit record), for example a one-person team with a documented compensating control.");
    setSetting("sod_reviews", reviews ? "1" : "0"); setSetting("sod_poam_closure", scope);
    audit(a, "Updated separation of duties settings", { details: { reviews, poam_closure: scope, reason: reason || undefined } });
    return "Separation of duties settings saved.";
  });
}

/* ---------- Continuous monitoring reports (CA-7) ---------- */

export async function submitConmonReport(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd), month = s(fd, "month");
    if (!CONMON_MONTH_RE.test(month)) throw new Error("Choose a month.");
    submitConmon(u, id, month, s(fd, "summary"));
    return "Monthly ConMon report submitted to the AO.";
  });
}

export async function acknowledgeConmonReport(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd), month = s(fd, "month");
    if (!CONMON_MONTH_RE.test(month)) throw new Error("Choose a month.");
    acknowledgeConmon(u, id, month, s(fd, "ack_note"));
    return "Report acknowledged.";
  });
}

/* ---------- Incidents (IR-4, IR-5, IR-6) ---------- */

function incidentInput(fd: FormData): IncidentInput {
  // A blank category would read as 0 (training and exercises), which has no reporting deadline: refuse it instead.
  if (!s(fd, "category").trim()) throw new Error("Choose a category.");
  return {
    title: s(fd, "title").slice(0, 200), category: n(fd, "category"), impact: s(fd, "impact"), pii: fd.get("pii") === "on",
    detected_at: formTime(s(fd, "detected_at")), description: s(fd, "description").slice(0, 8000), affected: s(fd, "affected").slice(0, 4000), affected_controls: s(fd, "affected_controls").slice(0, 500),
  };
}

export async function saveIncident(fd: FormData) {
  moduleForm("incidents");
  await handle(fd, (u) => {
    const id = sysId(fd), iid = n(fd, "incident_id");
    if (!iid) return `/systems/${id}/incidents/${createIncident(u, id, incidentInput(fd))}`;
    updateIncident(u, id, iid, { ...incidentInput(fd), root_cause: s(fd, "root_cause").slice(0, 8000), lessons: s(fd, "lessons").slice(0, 8000) });
    return "Incident saved.";
  });
}

export async function incidentAction(fd: FormData) {
  moduleForm("incidents");
  await handle(fd, (u) => {
    const id = sysId(fd), iid = n(fd, "incident_id"), op = s(fd, "op");
    if (op === "stage") { setIncidentStage(u, id, iid, s(fd, "stage"), s(fd, "note")); return `Stage set to ${s(fd, "stage")}.`; }
    if (op === "report") { recordIncidentReport(u, id, iid, formTime(s(fd, "reported_at")), s(fd, "report_to"), s(fd, "report_ref")); return "External report recorded."; }
    if (op === "note") { addIncidentNote(u, id, iid, s(fd, "note")); return "Note added."; }
    if (op === "poam") return `/systems/${id}/poam/${poamFromIncident(u, id, iid)}`;
    if (op === "fr") {
      const t = (k: string) => (s(fd, k) ? formTime(s(fd, k)) : null);
      saveIec(u, id, iid, { reportable: s(fd, "fr_reportable") as "" | "yes" | "no", evaluatedAt: t("fr_evaluated_at"), evaluation: s(fd, "fr_evaluation"),
        pain: s(fd, "fr_pain") ? Number(s(fd, "fr_pain")) : null, painNotes: s(fd, "fr_pain_notes"), coordinator: s(fd, "fr_coordinator"), startedAt: t("fr_started_at"),
        detectionSource: s(fd, "fr_detection_source"), functionalImpact: s(fd, "fr_functional_impact"), recoveryPlan: s(fd, "fr_recovery_plan"), agencies: listOf(s(fd, "fr_agencies")),
        observedActivity: s(fd, "fr_observed"), iocs: listOf(s(fd, "fr_iocs")), cves: listOf(s(fd, "fr_cves")), responseActivities: s(fd, "fr_response"), resolvedAt: t("fr_resolved_at") });
      return "FedRAMP incident evaluation saved.";
    }
    if (op === "fr_sent") { markIecSent(u, id, iid, s(fd, "type") as IecReport, formTime(s(fd, "at"))); return `FedRAMP ${s(fd, "type")} Incident Report recorded as sent.`; }
    throw new Error("Unknown action.");
  });
}

/** Record an incident response test or exercise (IR-3). */
export async function recordIrExercise(fd: FormData) {
  moduleForm("incidents");
  await handle(fd, (u) => {
    const id = sysId(fd);
    const r = recordIrExerciseLib(u, id, {
      exercise_date: s(fd, "exercise_date"), kind: pickOne(fd, "kind", IR_EXERCISE_KINDS, "Kind", "Tabletop exercise"), scenario: s(fd, "scenario"), participants: s(fd, "participants"),
      result: pickOne(fd, "result", IR_RESULTS, "Result", "Effective"), coordinated: fd.get("coordinated") === "on", findings: s(fd, "findings"),
      artifact_id: n(fd, "artifact_id") || null, makePoam: fd.get("make_poam") === "on",
    });
    return `Exercise recorded${r.poam ? `; POA&M item #${r.poam} opened` : ""}${r.counted ? "; counted on the IR-3 review" : ""}.`;
  });
}

export async function saveIncidentHours(fd: FormData) {
  moduleForm("incidents");
  await handle(fd, async () => {
    const a = await requireAdmin();
    const out: Record<number, number> = {};
    for (const c of INCIDENT_CATEGORIES) {
      const v = Number(fd.get(`h_${c.cat}`));
      if (!(Number.isFinite(v) && v >= 0 && v <= 720)) throw new Error(`Hours for CAT ${c.cat} must be 0 to 720.`);
      out[c.cat] = v;
    }
    setSetting("incident_report_hours", JSON.stringify(out));
    audit(a, "Updated incident reporting deadlines", { details: out });
    return "Incident reporting deadlines saved.";
  });
}

/* ---------- Penetration testing (CA-8) ---------- */

function pentestInput(fd: FormData): PentestInput {
  return {
    title: s(fd, "title"), kind: pickOne(fd, "kind", PENTEST_KINDS, "Kind", "Penetration test"), team: s(fd, "team"), independent: fd.get("independent") === "on", scope: s(fd, "scope"),
    roe_approved_by: s(fd, "roe_approved_by"), roe_approved_on: optDate(fd, "roe_approved_on", "Rules of engagement approved"),
    start_on: optDate(fd, "start_on", "Start"), end_on: optDate(fd, "end_on", "End"), report_on: optDate(fd, "report_on", "Report received"), notes: s(fd, "notes"),
  };
}

export async function savePentest(fd: FormData) {
  moduleForm("pentest");
  await handle(fd, (u) => {
    const id = sysId(fd), tid = n(fd, "pentest_id");
    if (!tid) return `/systems/${id}/pentest/${createPentest(u, id, pentestInput(fd))}`;
    updatePentest(u, id, tid, pentestInput(fd));
    return "Engagement saved.";
  });
}

export async function pentestAction(fd: FormData) {
  moduleForm("pentest");
  await handle(fd, (u) => {
    const id = sysId(fd), tid = n(fd, "pentest_id"), op = s(fd, "op");
    if (op === "status") { setPentestStatus(u, id, tid, s(fd, "status")); return `Status set to ${s(fd, "status")}.`; }
    if (op === "finding") {
      addPentestFinding(u, id, tid, { title: s(fd, "title"), severity: pickOne(fd, "severity", PENTEST_SEVERITIES, "Severity", "Moderate"), affected: s(fd, "affected"), controls: s(fd, "controls"), description: s(fd, "description"), recommendation: s(fd, "recommendation") });
      return "Finding recorded.";
    }
    if (op === "finding_status") { setPentestFindingStatus(u, id, tid, n(fd, "finding_id"), s(fd, "status"), s(fd, "resolution")); return "Finding updated."; }
    if (op === "poam") return `/systems/${id}/poam/${poamFromPentestFinding(u, id, tid, n(fd, "finding_id"))}`;
    throw new Error("Unknown action.");
  });
}

/* ---------- Contingency planning (CP-2, CP-4) ---------- */

export async function saveContingencyProfile(fd: FormData) {
  moduleForm("contingency");
  await handle(fd, (u) => {
    const id = sysId(fd);
    let approved: string | null;
    try { approved = isoDate(s(fd, "plan_approved_on")); } catch { throw new Error("Plan approved on: enter a date."); }
    saveCpProfile(u, id, {
      plan_artifact_id: n(fd, "plan_artifact_id") || null, plan_version: s(fd, "plan_version").slice(0, 60), plan_approved_on: approved,
      alt_storage: s(fd, "alt_storage").slice(0, 500), alt_processing: s(fd, "alt_processing").slice(0, 500), telecom: s(fd, "telecom").slice(0, 500),
      backup_frequency: s(fd, "backup_frequency").slice(0, 300), backup_location: s(fd, "backup_location").slice(0, 300), notes: s(fd, "notes").slice(0, 4000),
    });
    return "Contingency plan record saved.";
  });
}

export async function saveContingencyFunction(fd: FormData) {
  moduleForm("contingency");
  await handle(fd, (u) => {
    const id = sysId(fd);
    if (s(fd, "op") === "delete") { deleteCpFunction(u, id, n(fd, "function_id")); return "Function removed."; }
    saveCpFunction(u, id, n(fd, "function_id"), {
      name: s(fd, "name").slice(0, 200), priority: Math.max(1, Math.min(99, Math.floor(n(fd, "priority")) || 1)),
      mtd_hours: cpHours(s(fd, "mtd_hours")), rto_hours: cpHours(s(fd, "rto_hours")), rpo_hours: cpHours(s(fd, "rpo_hours")),
      dependencies: s(fd, "dependencies").slice(0, 1000), procedure: s(fd, "procedure").slice(0, 4000),
    });
    return "Function saved.";
  });
}

export async function recordContingencyTest(fd: FormData) {
  moduleForm("contingency");
  await handle(fd, (u) => {
    const id = sysId(fd);
    const measured = new Map<number, { recovery: number | null; loss: number | null }>();
    for (const f of cpFunctions(id)) {
      const rec = cpHours(s(fd, `rec_${f.id}`)), loss = cpHours(s(fd, `loss_${f.id}`));
      if (rec != null || loss != null) measured.set(f.id, { recovery: rec, loss });
    }
    const r = recordCpTest(u, id, revFor(id), {
      test_date: s(fd, "test_date"), kind: s(fd, "kind"), scenario: s(fd, "scenario").slice(0, 4000), participants: s(fd, "participants").slice(0, 1000),
      findings: s(fd, "findings").slice(0, 4000), artifact_id: n(fd, "artifact_id") || null, measured, makePoams: fd.get("make_poams") === "on",
    });
    return `Test recorded${r.result ? `: objectives ${r.result.toLowerCase()}` : ""}${r.poams.length ? `; POA&M item(s) ${r.poams.map((p) => "#" + p).join(", ")} opened` : ""}${r.review ? `; counted toward "${r.review}"` : ""}.`;
  });
}

/* ---------- Supply chain risk management (SR family) ---------- */

export async function uploadSbom(fd: FormData) {
  moduleForm("supply");
  await handle(fd, async (u) => {
    const id = sysId(fd);
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose an SBOM file.");
    if (f.size > SBOM_MAX) throw new Error("The SBOM is larger than 50 MB.");
    const r = importSbom(u, id, f.name, Buffer.from(await f.arrayBuffer()), n(fd, "component_id") || null);
    const dirs = directivesNowMatching(u, id);
    const dirNote = dirs.length ? ` Open directive(s) whose package search now finds this system: ${dirs.map((d) => `${d.number}${d.affected ? " (in the affected range)" : " (version to check)"}`).join(", ")}. Add it on the directive's page.` : "";
    return `${r.sbom.format} ${r.sbom.specVersion.replace(/^SPDX-/, "")} SBOM imported: ${r.sbom.packages.length} package(s)${r.sbom.vulns.length ? `, ${r.sbom.vulns.length} vulnerability record(s)` : ""}${r.replaced ? "; it replaced the earlier version of the same document" : ""}. ${r.quality.meetsMinimum ? "It meets the NTIA minimum elements." : `NTIA minimum elements: ${r.quality.issues.join(" ")}`}` + dirNote;
  });
}

export async function sbomAction(fd: FormData) {
  moduleForm("supply");
  await handle(fd, (u) => {
    const id = sysId(fd), op = s(fd, "op");
    if (op === "delete") { deleteSbom(u, id, n(fd, "sbom_id")); return "SBOM deleted."; }
    if (op === "poam") return `/systems/${id}/poam/${vulnPoam(u, id, revFor(id), n(fd, "vuln_id"))}`;
    throw new Error("Unknown action.");
  });
}

export async function saveSupplierAction(fd: FormData) {
  moduleForm("supply");
  await handle(fd, (u) => {
    const id = sysId(fd);
    if (s(fd, "op") === "delete") { deleteSupplier(u, id, n(fd, "supplier_id")); return "Supplier removed."; }
    let assessed: string | null;
    try { assessed = isoDate(s(fd, "last_assessed")); } catch { throw new Error("Last assessed: enter a date."); }
    if (assessed && assessed > today10()) throw new Error("The assessment date cannot be in the future.");
    saveSupplier(u, id, n(fd, "supplier_id"), {
      name: s(fd, "name").slice(0, 200), products: s(fd, "products").slice(0, 500), country: s(fd, "country").slice(0, 100), criticality: s(fd, "criticality"),
      last_assessed: assessed, result: s(fd, "result") || "Not assessed", attestation_artifact_id: n(fd, "attestation_artifact_id") || null, notes: s(fd, "notes").slice(0, 2000),
    });
    return "Supplier saved.";
  });
}

export async function saveProhibitedSources(fd: FormData) {
  moduleForm("supply");
  await handle(fd, async () => {
    const a = await requireAdmin();
    const lines = String(fd.get("prohibited") ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const list = lines.map((l, i) => {
      const [name, pattern, basis] = l.split("|").map((x) => x.trim());
      if (!name || !(pattern || name)) throw new Error(`Line ${i + 1}: use "Name | match text | basis".`);
      return { name: name.slice(0, 100), pattern: (pattern || name).slice(0, 100), basis: (basis ?? "").slice(0, 200) };
    });
    setSetting("scrm_prohibited", JSON.stringify(list));
    audit(a, "Updated prohibited sources list", { details: { entries: list.map((p) => p.name) } });
    return `Prohibited sources saved (${list.length}).`;
  });
}

/* ---------- Risk register (RA-3, PM-9, PM-28) ---------- */

export async function saveRiskAction(fd: FormData) {
  await handle(fd, async (u) => {
    const systemId = n(fd, "system_id");
    const rl = s(fd, "residual_likelihood") || null, ri = s(fd, "residual_impact") || null;
    const r = await saveRisk(u, systemId, n(fd, "risk_id"), {
      title: s(fd, "title").slice(0, 300), threat: s(fd, "threat").slice(0, 2000), threat_type: s(fd, "threat_type"), vulnerability: s(fd, "vulnerability").slice(0, 2000),
      likelihood: s(fd, "likelihood"), impact: s(fd, "impact"), response: s(fd, "response"), response_plan: s(fd, "response_plan").slice(0, 4000), owner: s(fd, "owner").slice(0, 200),
      status: s(fd, "status") || "Open", controls: s(fd, "controls").slice(0, 500), notes: s(fd, "notes").slice(0, 4000), residual_likelihood: rl, residual_impact: ri,
    });
    return r.voided ? "Risk saved. Its rating or response changed, so the earlier acceptance no longer applies: it must be accepted again." : "Risk saved.";
  });
}

/* ---------- threat models (threat-model-core.ts) ---------- */

export async function threatModelAction(fd: FormData) {
  moduleForm("threats");
  await handle(fd, async (u) => {
    const op = s(fd, "op"), id = n(fd, "id") || 0;
    if (op === "save") {
      const sid = sysId(fd);
      const mid = await saveModel(u, sid, id, { method: s(fd, "method"), title: s(fd, "title"), scope: s(fd, "scope") });
      return id ? "Threat model saved." : withParam(`/systems/${sid}/threats/models/${mid}`, "ok", "Threat model added.");
    }
    if (op === "stages") {
      const notes: Record<string, string> = {};
      for (const [k, v] of fd.entries()) if (k.startsWith("stage_") && typeof v === "string") notes[k.slice(6)] = v;
      await saveStages(u, id, notes);
      return "Notes saved.";
    }
    if (op === "status") { await setModelStatus(u, id, s(fd, "status")); return s(fd, "status") === "Reviewed" ? "Marked reviewed." : "Back to draft."; }
    if (op === "delete") { const m = await deleteModel(u, id); return withParam(`/systems/${m.system_id}/threats/models`, "ok", "Threat model deleted."); }
    throw new Error("Unknown action.");
  });
}

export async function threatEntryAction(fd: FormData) {
  moduleForm("threats");
  await handle(fd, async (u) => {
    const op = s(fd, "op"), id = n(fd, "id") || 0;
    if (op === "save") {
      const parent = s(fd, "parent_id");
      await saveEntry(u, n(fd, "model_id"), id, {
        element: s(fd, "element"), category: s(fd, "category"), threat: s(fd, "threat"), attack_id: s(fd, "attack_id").toUpperCase(),
        likelihood: s(fd, "likelihood"), impact: s(fd, "impact"), mitigation: s(fd, "mitigation"), controls: s(fd, "controls"),
        status: s(fd, "status") || "Open", parent_id: parent ? Number(parent) : null, gate: s(fd, "gate") || "OR",
      }, Object.fromEntries(DREAD.map((d) => [d.key, s(fd, `dread_${d.key}`)])));
      return id ? "Entry saved." : "Entry added.";
    }
    if (op === "delete") { await deleteEntry(u, id); return "Entry deleted."; }
    if (op === "risk") { await entryToRisk(u, id); return "Added to the risk register. Review its rating and response there."; }
    throw new Error("Unknown action.");
  });
}

export async function riskOp(fd: FormData) {
  await handle(fd, async (u) => {
    const id = n(fd, "risk_id"), op = s(fd, "op");
    const r = riskById(id);
    if (!r) throw new Error("Risk not found.");
    if (op === "accept") { await acceptRisk(u, id, s(fd, "rationale"), s(fd, "expires")); return "Risk accepted."; }
    if (op === "review") { await reviewRisk(u, id); return "Review recorded."; }
    if (op === "delete") { await deleteRiskRow(u, id); return "Risk deleted."; }
    if (op === "poam") return `/systems/${r.system_id}/poam/${await riskPoam(u, revFor(r.system_id), id)}`;
    throw new Error("Unknown action.");
  });
}

/* ---------- Customer responsibility matrix (cloud inheritance) ---------- */

export async function uploadCrm(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd);
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose the provider's CRM spreadsheet.");
    if (!TABLE_EXT_CRM.test(f.name)) throw new Error("Choose a .xlsx or .csv file.");
    if (f.size > 20 * 1024 * 1024) throw new Error("The file is larger than 20 MB.");
    const fid = readCrmUpload(u, id, f.name, Buffer.from(await f.arrayBuffer()));
    const p = s(fd, "provider_id");
    return `/systems/${id}/implement?crm=${fid}${p ? `&provider=${encodeURIComponent(p)}` : ""}#crm`;
  });
}

export async function applyCrmAction(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd);
    const imp = storedCrm(id, n(fd, "file_id"), u.id);
    if (!imp) throw new Error("That upload has expired or was already applied. Upload the file again.");
    const r = applyCrm(u, id, imp, { id: n(fd, "provider_id") || null, name: s(fd, "provider_name"), authorization: s(fd, "authorization") });
    return `/systems/${id}/implement?ok=${encodeURIComponent(`Responsibility matrix applied: ${r.changed} control(s) changed, responsibilities recorded on ${r.texts}.`)}#crm`;
  });
}

export async function saveProviderAction(fd: FormData) {
  await handle(fd, (u) => {
    saveCrmProvider(u, sysId(fd), n(fd, "provider_id"), s(fd, "name"), s(fd, "authorization"), s(fd, "fedramp_id"));
    return "Provider saved.";
  });
}

/* ---------- Organization hierarchy ---------- */

export async function orgUnitAction(fd: FormData) {
  await handle(fd, async () => {
    const op = s(fd, "op"), id = n(fd, "unit_id"), parent = n(fd, "parent_id") || null;
    if (op === "create") { await createOrgUnit(s(fd, "name"), parent); return "Unit added."; }
    if (op === "update") { await updateOrgUnit(id, s(fd, "name"), parent); return "Unit saved."; }
    if (op === "delete") { await deleteOrgUnit(id); return "Unit deleted."; }
    if (op === "grant") { await grantUnitRole(id, n(fd, "user_id"), s(fd, "role")); return "Role granted. It applies to every system in the unit and the units below it."; }
    if (op === "revoke") { await revokeUnitRole(id, n(fd, "user_id"), s(fd, "role")); return "Role removed."; }
    throw new Error("Unknown action.");
  });
}

export async function setSystemUnitAction(fd: FormData) {
  await handle(fd, async (u) => {
    await setSystemUnit(u, sysId(fd), n(fd, "org_unit_id") || null);
    return "Organization unit saved.";
  });
}

/* ---------- Evidence requests (assessment data calls) ---------- */

export async function evidenceAction(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd), rid = n(fd, "request_id"), op = s(fd, "op");
    const back = (msg: string, which = rid) => withParam(`/systems/${id}/evidence?r=${which}#request`, "ok", msg);
    if (op === "create") {
      let due: string | null;
      try { due = isoDate(s(fd, "due_date")); } catch { throw new Error("Due date: enter a date."); }
      const pa = n(fd, "profile_assessment_id"), pref = s(fd, "profile_req_ref");
      const nid = createEvidenceRequest(u, id, { title: s(fd, "title"), detail: s(fd, "detail"), assessment_id: n(fd, "assessment_id") || null, control_id: s(fd, "control_id") ? cidFor(id, s(fd, "control_id")) : null, assignee_id: n(fd, "assignee_id"), due_date: due,
        profile: pa && pref ? { assessment_id: pa, req_ref: pref } : null });
      if (pa && pref) return withParam(`/frameworks/profiles/assessments/${pa}#req-${encodeURIComponent(pref)}`, "ok", `Evidence requested (#${nid}). The assignee answers it on the system's Evidence requests page.`);
      return back("Evidence requested.", nid);
    }
    if (op === "respond") {
      const r = evidenceRequestById(id, rid);
      if (!r) throw new Error("Evidence request not found.");
      const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
      // Check the response is allowed before storing anything.
      respondEvidenceCheck(u, id, r, { response: s(fd, "response"), files: files.length + evidenceFiles(rid).length });
      if (files.length) await storeArtifacts(u, id, files, { control_id: r.control_id, poam_id: null, assessment_id: r.assessment_id, evidence_request_id: rid, title: "", category: "Evidence", expires_at: null });
      respondEvidenceRequest(u, id, rid, s(fd, "response"), files.length);
      return back("Evidence submitted for review.");
    }
    if (op === "accept" || op === "return") { reviewEvidenceRequest(u, id, rid, op === "accept", s(fd, "note")); return back(op === "accept" ? "Evidence accepted." : "Returned to the team with your note."); }
    if (op === "cancel") { cancelEvidenceRequest(u, id, rid); return back("Request cancelled."); }
    throw new Error("Unknown action.");
  });
}

/* ---------- Comment threads and @mentions ---------- */

export async function commentAction(fd: FormData) {
  await handle(fd, async (u) => {
    const op = s(fd, "op");
    if (op === "read-mention") { const c = readMention(u, n(fd, "comment_id")); return commentLink(c.system_id, c.entity, c.ref); }
    if (op === "read-all") { const k = readAllMentions(u); return `${k} mention(s) marked read.`; }
    const id = sysId(fd);
    if (op === "add" || op === "reply") {
      const entity = s(fd, "entity");
      if (!isCommentEntity(entity)) throw new Error("Unknown record type.");
      addComment(u, id, { entity, ref: s(fd, "ref"), body: String(fd.get("body") ?? ""), parent_id: op === "reply" ? n(fd, "parent_id") || null : null });
      return op === "reply" ? "Reply posted." : "Comment posted.";
    }
    if (op === "delete") { deleteComment(u, id, n(fd, "comment_id")); return "Comment deleted."; }
    if (op === "resolve" || op === "reopen") { resolveThread(u, id, n(fd, "comment_id"), op === "resolve"); return op === "resolve" ? "Thread resolved." : "Thread reopened."; }
    throw new Error("Unknown action.");
  });
}

/* ---------- Registration profile (P-18) ---------- */

export async function saveRegistrationAction(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd);
    const date = (k: string, label: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error(`${label}: enter a date.`); } };
    const k = saveRegistration(u, id, {
      classification: s(fd, "classification"), networks: fd.getAll("networks").map(String), nss: !!fd.get("nss"), fisma_reportable: !!fd.get("fisma_reportable"),
      mission_criticality: s(fd, "mission_criticality"), hva: !!fd.get("hva"), hva_id: s(fd, "hva_id"),
      cloud_model: s(fd, "cloud_model"), cloud_level: s(fd, "cloud_level"), cloud_provider: s(fd, "cloud_provider"),
      cssp_provider: s(fd, "cssp_provider"), cssp_signed: date("cssp_signed", "CSSP agreement signed"), cssp_expires: date("cssp_expires", "CSSP agreement expires"),
      connection_approval: s(fd, "connection_approval"), connection_ref: s(fd, "connection_ref"), connection_expires: date("connection_expires", "Connection approval expires"), operated_by: s(fd, "operated_by"),
      dod_component: s(fd, "dod_component"), ditpr_id: s(fd, "ditpr_id"), inventory_id: s(fd, "inventory_id"),
      fr_type: s(fd, "fr_type"), fr_path: s(fd, "fr_path"), fr_class: s(fd, "fr_class"), fr_cpo_uri: s(fd, "fr_cpo_uri"), fr_id: s(fd, "fr_id"),
    });
    return k ? "Registration profile saved." : "No changes.";
  });
}

/* ---------- Organization policy and procedure library ---------- */

export async function policyAction(fd: FormData) {
  await handle(fd, async (u) => {
    if (!u.is_admin) throw new Error("Only an administrator can manage organization policies.");
    const op = s(fd, "op"), id = n(fd, "doc_id") || null;
    const date = (k: string, label: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error(`${label}: enter a date.`); } };
    if (op === "save") {
      const f = fd.get("file");
      let file: { filename: string; stored_name: string; sha256: string; size: number } | null = null;
      if (f instanceof File && f.size > 0) {
        const ext = path.extname(f.name).toLowerCase();
        if (!ALLOWED_EXT.has(ext)) throw new Error(`File type ${ext || "(none)"} is not allowed.`);
        if (f.size > 50 * 1024 * 1024) throw new Error(`${f.name} is larger than 50 MB.`);
        const buf = Buffer.from(await f.arrayBuffer());
        file = { filename: path.basename(f.name).slice(0, 200), stored_name: `policy-${crypto.randomUUID()}${ext}`, sha256: crypto.createHash("sha256").update(buf).digest("hex"), size: f.size };
        fs.writeFileSync(path.join(UPLOAD_DIR, file.stored_name), buf, { flag: "wx" });
      }
      let saved: { id: number; replaced: string | null };
      try {
        saved = savePolicyDoc(u, id, {
          family: s(fd, "family"), kind: s(fd, "kind"), title: s(fd, "title"), status: s(fd, "status"), owner: s(fd, "owner"), version: s(fd, "version"), approved_by: s(fd, "approved_by"),
          approved_date: date("approved_date", "Approved"), last_review: date("last_review", "Last review"), review_months: n(fd, "review_months") || 12, location: s(fd, "location"), notes: String(fd.get("notes") ?? ""),
        }, file);
      } catch (e) {
        // Nothing points at a file whose document wasn't saved.
        if (file) { try { fs.unlinkSync(path.join(UPLOAD_DIR, file.stored_name)); } catch { /* already gone */ } }
        throw e;
      }
      // The file a new upload replaced is no longer the document's: remove it rather than leave it on disk.
      if (saved.replaced) { try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(saved.replaced))); } catch { /* already gone */ } }
      const nid = saved.id;
      return withParam(`/organization/policies?d=${nid}#doc`, "ok", id ? "Document saved." : "Document added.");
    }
    if (op === "review") {
      const on = date("reviewed_on", "Reviewed on");
      if (!on) throw new Error("Reviewed on: enter a date.");
      recordPolicyReview(u, id!, { reviewed_on: on, outcome: s(fd, "outcome"), version: s(fd, "version"), note: s(fd, "note") });
      return "Review recorded.";
    }
    if (op === "delete") {
      const stored = deletePolicyDoc(u, id!);
      if (stored) { try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(stored))); } catch { /* already gone */ } }
      return withParam("/organization/policies", "ok", "Draft deleted.");
    }
    throw new Error("Unknown action.");
  });
}

/* ---------- RMF schedule ---------- */

export async function scheduleAction(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd), op = s(fd, "op");
    const date = (k: string, label: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error(`${label}: enter a date.`); } };
    if (op === "generate") {
      const target = date("target", "Target decision");
      if (!target) throw new Error("Target decision: enter a date.");
      generatePlan(u, id, target, date("cycle_start", "Cycle start"), !!fd.get("replace"));
      return "Schedule planned from the target date.";
    }
    if (op === "save") {
      const ids = fd.getAll("mid").map(Number);
      const k = savePlan(u, id, ids.map((m) => ({ id: m, title: s(fd, `title_${m}`), planned: date(`planned_${m}`, "Planned"), actual: date(`actual_${m}`, "Actual"), notes: s(fd, `notes_${m}`) })), date("cycle_start", "Cycle start"));
      return k ? `Schedule saved (${k} date change(s)).` : "Schedule saved.";
    }
    if (op === "rebaseline") { const k = rebaseline(u, id, s(fd, "reason")); return `Re-baselined ${k} milestone(s).`; }
    if (op === "add") { addMilestone(u, id, s(fd, "title"), date("planned", "Planned")); return "Milestone added."; }
    if (op === "delete") { deleteMilestone(u, id, n(fd, "milestone_id")); return "Milestone deleted."; }
    throw new Error("Unknown action.");
  });
}

/* ---------- Access requests and rules of behavior ---------- */

/** The one action the rules-of-behavior gate lets through. */
export async function acknowledgeRobAction(fd: FormData) {
  await handle(fd, (u) => { acknowledgeRob(u, s(fd, "rob_version")); return "Rules of behavior acknowledged."; }, { ungated: true, who: "any" });
}

export async function accessAction(fd: FormData) {
  await handle(fd, (u) => {
    const op = s(fd, "op");
    if (op === "request") {
      const id = createAccessRequest(u, { system_id: n(fd, "system_id"), role: s(fd, "role"), justification: s(fd, "justification"), supervisor_id: n(fd, "supervisor_id") || null, rob_version: s(fd, "rob_version"), rob_ack: !!fd.get("rob_ack") });
      return withParam(`/access#r${id}`, "ok", "Request sent to your supervisor.");
    }
    if (op === "approve" || op === "deny") return decideAccessRequest(u, n(fd, "request_id"), op === "approve", s(fd, "note"));
    if (op === "withdraw") { withdrawAccessRequest(u, n(fd, "request_id")); return "Request withdrawn."; }
    if (op === "save-rob") { return saveRob(u, String(fd.get("rob_text") ?? ""), !!fd.get("rob_gate")) ? "Rules of behavior settings saved." : "No changes."; }
    throw new Error("Unknown action.");
  });
}

/* ---------- CISA KEV catalog ---------- */

export async function kevAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const op = s(fd, "op");
    if (op === "clear") { clearKev(); audit(a, "Cleared CISA KEV catalog"); return "KEV catalog cleared."; }
    if (op === "auto") {
      const on = !!fd.get("kev_auto");
      setSetting("kev_auto", on ? "1" : "");
      audit(a, "Updated CISA KEV settings", { details: { scheduled_download: on } });
      return on ? "The KEV catalog will be downloaded from CISA daily." : "Scheduled KEV download turned off.";
    }
    let text: string, source: string;
    if (op === "download") {
      const res = await outboundFetch(KEV_URL);
      if (!res.ok) throw new Error(`CISA returned HTTP ${res.status}.`);
      text = await res.text(); source = "CISA feed";
    } else {
      const f = fd.get("file");
      if (!(f instanceof File) || !f.size) throw new Error("Choose the KEV catalog file (.json or .csv).");
      if (f.size > 30 * 1024 * 1024) throw new Error("File is larger than 30 MB.");
      text = await f.text(); source = f.name;
    }
    const c = parseKev(text);
    const n = saveKev(c, source);
    audit(a, "Loaded CISA KEV catalog", { details: { version: c.version, entries: n, skipped: c.skipped || undefined, source } });
    return `Loaded ${n} known exploited vulnerabilities (catalog ${c.version}).${c.skipped ? ` Skipped ${c.skipped} incomplete entr${c.skipped === 1 ? "y" : "ies"}.` : ""}`;
  });
}

/* ---------- FedRAMP Ongoing Certification Reports ---------- */

export async function ocrAction(fd: FormData) {
  moduleForm("fedramp");
  await handle(fd, (u) => {
    const id = sysId(fd), op = s(fd, "op");
    const page = (rid: number, msg: string) => withParam(`/systems/${id}/reports/ocr?report=${rid}`, "ok", msg);
    if (op === "create") return page(createOcr(u, id), "Report started for the next period.");
    const rid = n(fd, "report_id");
    if (op === "save") {
      const lines = (k: string) => s(fd, k).split(/\n+/);
      saveOcr(u, id, rid, { from: s(fd, "from"), to: s(fd, "to"), entries: { dataChanges: lines("data_changes"), recommendations: lines("recommendations"),
        agencies: lines("agencies"), acceptedSummary: s(fd, "accepted_summary"), feedbackSummary: s(fd, "feedback_summary") } });
      return page(rid, "Report saved.");
    }
    if (op === "sent") { let at: string | null; try { at = isoDate(s(fd, "sent_at")); } catch { throw new Error("Sent on: enter a date."); } markOcrSent(u, id, rid, at); return page(rid, at ? "Report recorded as sent." : "Sent date cleared."); }
    throw new Error("Unknown action.");
  });
}

/* ---------- FedRAMP Certification Package Overview ---------- */

export async function cpoAction(fd: FormData) {
  moduleForm("fedramp");
  await handle(fd, (u) => {
    const id = sysId(fd);
    const lines = (k: string) => s(fd, k).split(/\n+/).map((x) => x.trim()).filter(Boolean);
    const cells = (k: string) => lines(k).map((l) => l.split("|").map((c) => c.trim()));
    const repo = (k: string, type: string) => (s(fd, `${k}_url`) ? { types: [type], url: s(fd, `${k}_url`), description: s(fd, `${k}_desc`), auth: !!fd.get(`${k}_auth`), access: s(fd, `${k}_access`) } : null);
    const providers = all<{ name: string }>("SELECT name FROM external_providers WHERE system_id = ? ORDER BY name", id); // the order the page lists them in
    saveCpo(u, id, {
      providerName: s(fd, "provider_name"), uei: s(fd, "uei"), website: s(fd, "website"), logo: s(fd, "logo"), deploymentModel: s(fd, "deployment_model"),
      categories: fd.getAll("categories").map(String), trustCenter: repo("tc", "Trust Center"), secureConfig: repo("scg", "Secure Configuration Guidance"),
      repositories: cells("repositories").map(([types, url, description]) => ({ types: (types ?? "").split(",").map((t) => t.trim()).filter(Boolean), url: url ?? "", description: description ?? "", auth: false, access: "" })),
      contacts: cells("contacts").map(([type, name, email, phone]) => ({ type: type ?? "", name: name ?? "", email: email ?? "", phone: phone ?? "" })),
      assessorName: s(fd, "assessor_name"), assessorId: s(fd, "assessor_id"), advisors: lines("advisors"),
      services: cells("services").map(([name, description, available]) => ({ name: name ?? "", description: description ?? "", available: available || null })),
      thirdPartyUse: Object.fromEntries(providers.map((p, i) => [p.name, s(fd, `use_${i}`)]).filter(([, v]) => v)),
    });
    return "Certification Package Overview saved.";
  });
}

/* ---------- FedRAMP rules release check ---------- */

export async function fr26ReleaseAction(fd: FormData) {
  moduleForm("fedramp");
  await handle(fd, async () => {
    const a = await requireAdmin();
    const c = await checkFr26Release();
    audit(a, "Checked for a newer FedRAMP rules release", { details: { bundled: c.bundled, latest: c.last?.tag } });
    return c.state === "newer" ? `FedRAMP has published release ${c.last!.tag}; RAMP bundles ${c.bundled}.` : `The bundled release ${c.bundled} is the latest.`;
  });
}

/* ---------- FedRAMP Marketplace data ---------- */

export async function marketplaceAction(fd: FormData) {
  moduleForm("fedramp");
  await handle(fd, async () => {
    const a = await requireAdmin();
    const op = s(fd, "op");
    if (op === "clear") { clearMarketplace(); audit(a, "Cleared FedRAMP Marketplace data"); return "Marketplace data cleared."; }
    if (op === "auto") {
      const on = !!fd.get("mkt_auto");
      setSetting("mkt_auto", on ? "1" : "");
      audit(a, "Updated FedRAMP Marketplace settings", { details: { scheduled_download: on } });
      return on ? "The Marketplace data will be downloaded daily." : "Scheduled Marketplace download turned off.";
    }
    let d: ReturnType<typeof parseMarketplace>, source: string;
    if (op === "download") { d = parseMarketplace(await (await outboundFetch(MKT_URL)).text()); source = "FedRAMP Marketplace data (GitHub)"; }
    else {
      const f = fd.get("file");
      if (!(f instanceof File) || !f.size) throw new Error("Choose the Marketplace data.json file.");
      if (f.size > 50 * 1024 * 1024) throw new Error("File is larger than 50 MB.");
      d = parseMarketplace(await f.text()); source = f.name;
    }
    const n = saveMarketplace(d, source);
    audit(a, "Loaded FedRAMP Marketplace data", { details: { offerings: n, lastChange: d.lastChange, skipped: d.skipped || undefined, source } });
    return `Loaded ${n} cloud service offerings${d.lastChange ? ` (Marketplace data of ${d.lastChange.slice(0, 10)})` : ""}.`;
  });
}

/* ---------- Offline assessment workbook ---------- */

export async function importAssessmentWorkbook(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, async (u) => {
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose the filled-in workbook (.xlsx).");
    if (f.size > 30 * 1024 * 1024) throw new Error("File is larger than 30 MB.");
    return importAssessmentWb(u, n(fd, "assessment_id"), Buffer.from(await f.arrayBuffer()), !!fd.get("overwrite"));
  });
}

/* ---------- Account roster import ---------- */

export async function importRosterAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose the roster file (.csv or .xlsx).");
    if (f.size > 10 * 1024 * 1024) throw new Error("File is larger than 10 MB.");
    const { rows } = readTable(f.name, Buffer.from(await f.arrayBuffer()), hasColumns(/^(user ?name|login|account)$/i));
    return importRoster(a, rows, !!fd.get("check_only"));
  });
}

/* ---------- Authorization package readiness ---------- */

export async function remediationTimelinesAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const n = saveRemediationTimelines(a, timelinesFromForm((k) => { const v = fd.get(k); return typeof v === "string" ? v : null; }));
    return n ? `Saved: ${n} timeline(s) changed.` : "Saved: no changes.";
  });
}

export async function readinessGateAction(fd: FormData) {
  await handle(fd, async () => { const a = await requireAdmin(); setReadinessGate(a, !!fd.get("readiness_gate")); return "Saved."; });
}

/* ---------- API tokens ---------- */

/** A new token is shown once on the account page through a short-lived cookie, never in a URL. */
async function showTokenOnce(secret: string) {
  (await cookies()).set("rmf_new_token", secret, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/account", maxAge: 60 });
}

/**
 * My work → Calendar of due dates → Create a subscription link: a calendar token lasting as long as the administrator
 * allows, then the account page, which shows the address to subscribe to once, with the kinds of event ticked.
 */
export async function calendarLinkAction(fd: FormData) {
  // The button sits in the download's GET form, which carries no return address so that the download's address stays short.
  if (!fd.get("_back")) fd.set("_back", "/inbox#calendar");
  await handle(fd, async (u) => {
    const k = parseCalendarKinds(fd.getAll("kinds").map(String));
    if (k.problem) throw new Error(k.problem);
    await showTokenOnce(createToken(u, `Calendar link ${todayIso()}`, "calendar", apiSettings().maxDays));
    return `/account${k.kinds ? `?kinds=${[...k.kinds].join(",")}` : ""}#api`;
  });
}

export async function apiTokenAction(fd: FormData) {
  await handle(fd, async (u) => {
    const op = s(fd, "op");
    if (op === "create") {
      await showTokenOnce(createToken(u, s(fd, "name"), s(fd, "scope"), n(fd, "days")));
      return "Token created. Copy it now; it won't be shown again.";
    }
    if (op === "revoke") { revokeToken(u, n(fd, "token_id")); return "Token revoked."; }
    if (op === "copied") { (await cookies()).delete({ name: "rmf_new_token", path: "/account" }); return "/account#api"; }
    throw new Error("Unknown action.");
  });
}

export async function apiSettingsAction(fd: FormData) {
  await handle(fd, async () => { const a = await requireAdmin(); saveApiSettings(a, !!fd.get("api_enabled"), n(fd, "api_max_days")); return "API settings saved."; });
}

/* ---------- Artifact lifecycle ---------- */

export async function artifactAction(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd), aid = n(fd, "artifact_id"), op = s(fd, "op");
    const date = (k: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error("Review date: enter a date."); } };
    if (op === "edit") { updateArtifact(u, id, aid, { title: s(fd, "title"), category: pickOne(fd, "category", ARTIFACT_CATEGORIES, "Category", "Evidence"), control_id: s(fd, "control_id") ? cidFor(id, s(fd, "control_id")) : null, expires_at: date("expires_at") }); return "Artifact updated."; }
    if (op === "review") { const next = reviewArtifact(u, id, aid, n(fd, "months") || null); return `Review recorded; next review ${next}.`; }
    if (op === "version") {
      assertRole(u, id, [...EDITOR_ROLES, "SCA"], "upload artifacts");
      const old = artifactById(id, aid);
      if (!old) throw new Error("Artifact not found.");
      if (old.superseded_at) throw new Error("That version was already replaced; add the new version to the current one.");
      const f = fd.get("file");
      if (!(f instanceof File) || !f.size) throw new Error("Choose the new version's file.");
      const [nid] = await storeArtifacts(u, id, [f], { control_id: old.control_id, poam_id: old.poam_id, assessment_id: old.assessment_id, evidence_request_id: null, title: s(fd, "title") || old.title, category: old.category,
        expires_at: artifactReviewDate(date("expires_at"), old.category, new Date().toISOString().slice(0, 10)) });
      supersedeArtifact(u, id, aid, nid);
      return withParam(`/systems/${id}/artifacts?a=${nid}#manage`, "ok", "New version uploaded; the previous one is kept as history.");
    }
    throw new Error("Unknown action.");
  });
}

/* ---------- Security metrics snapshots ---------- */

export async function metricsAction(fd: FormData) {
  await handle(fd, (u) => {
    if (s(fd, "op") === "delete") { deleteMetricsSnapshot(u, n(fd, "snapshot_id")); return "Snapshot deleted."; }
    saveMetricsSnapshot(u, n(fd, "unit") || null, s(fd, "fisma") === "1", s(fd, "label"));
    return "Snapshot saved.";
  });
}

/* ---------- Owners ---------- */

export async function assignAction(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd), owner = n(fd, "owner_id") || null;
    const changed = s(fd, "kind") === "control" ? setControlOwner(u, id, s(fd, "control_id"), owner) : setPoamOwner(u, id, n(fd, "poam_id"), owner);
    return changed ? (owner ? "Owner assigned." : "Owner removed.") : "No change.";
  });
}

/* ---------- Cybersecurity integration layer ---------- */

const integCanImport = (u: User, c: IntegConnector) => integAssertCanImport(u, c);

export async function integConnectorAction(fd: FormData) {
  moduleForm("integrations");
  await handle(fd, async (u) => {
    const op = s(fd, "op"), id = n(fd, "connector_id");
    if (op === "create" || op === "update") {
      const a = await requireAdmin();
      const im = integImpl(s(fd, "impl"));
      if (!im) throw new Error("Choose a connector type.");
      const cfg: Record<string, string> = {};
      for (const f of im.fields ?? []) {
        const v = s(fd, `cfg_${f.key}`);
        // Required settings are entered on the connector after it is created, so they are checked when saved there.
        if (f.required && !v && op === "update") throw new Error(`${f.label} is required.`);
        if (f.secret && v && !/^RMF_INTEG_[A-Z0-9_]{1,60}$/.test(v)) throw new Error(`${f.label}: enter the name of an environment variable that starts with RMF_INTEG_, not the secret itself.`);
        if (v) cfg[f.key] = v.slice(0, 500);
      }
      if (im.kind === "file" && op === "update") { const wd = s(fd, "watch_dir"); integCheckWatchDir(wd); if (wd) cfg.watchDir = wd.slice(0, 500); }
      const name = s(fd, "name") || im.label;
      if (op === "update") im.validate?.(cfg);
      assertMarking(s(fd, "marking"), "The connector");
      const vals = [s(fd, "product") || im.key, im.key, name, JSON.stringify(cfg), n(fd, "schedule_minutes") || null, n(fd, "system_id") || null, s(fd, "environment") || "default", s(fd, "marking")] as const;
      if (op === "create") {
        const nid = Number(run("INSERT INTO integ_connectors(product, impl, name, config, schedule_minutes, system_id, environment, marking, created_by) VALUES (?,?,?,?,?,?,?,?,?)", ...vals, a.id).lastInsertRowid);
        audit(a, "Created integration connector", { entity: "integ_connector", id: nid, details: { impl: im.key, name, settings: Object.keys(cfg) } });
        return `/integrations/connectors/${nid}?ok=Connector+created.`;
      }
      run("UPDATE integ_connectors SET product = ?, impl = ?, name = ?, config = ?, schedule_minutes = ?, system_id = ?, environment = ?, marking = ? WHERE id = ?", ...vals, id);
      audit(a, "Updated integration connector", { entity: "integ_connector", id, details: { name, settings: Object.keys(cfg) } });
      return "Connector saved.";
    }
    const c = integConnector(id);
    if (!c) throw new Error("Connector not found.");
    if (op === "enable" || op === "disable") {
      const a = await requireAdmin();
      run("UPDATE integ_connectors SET enabled = ? WHERE id = ?", op === "enable" ? 1 : 0, id);
      audit(a, `${op === "enable" ? "Enabled" : "Disabled"} integration connector`, { entity: "integ_connector", id });
      return op === "enable" ? "Connector enabled." : "Connector disabled; its data stays.";
    }
    if (op === "delete") {
      const a = await requireAdmin();
      run("DELETE FROM integ_connectors WHERE id = ?", id);
      audit(a, "Deleted integration connector", { entity: "integ_connector", id, details: { name: c.name } });
      return "/integrations?ok=Connector+deleted.+Its+observations+stay+as+evidence.";
    }
    integCanImport(u, c);
    if (op === "test") {
      const rid = integStartRun(c, "test", u);
      try { const m = await integTestApi(c); integFinishRun(c, rid, "ok", {}, [m]); return m; }
      catch (e) { integFinishRun(c, rid, "failed", {}, [msg(e)]); throw e; }
    }
    if (op === "sync") {
      if (!c.enabled) throw new Error("The connector is disabled.");
      if (integImpl(c.impl)?.kind === "file") { if (!u.is_admin) throw new Error("Only an administrator checks a watched folder."); return integSyncWatched(u, c); }
      if (c.impl === "syslog_spool") return integSyncSpool(u, c);
      if (c.impl === "acas_app" || c.impl === "stig_app") return integSyncInternal(u, c);
      return (await integSyncApi(u, c)).message ?? "Synced.";
    }
    if (op === "preview") {
      if (!c.enabled) throw new Error("The connector is disabled. Turn it on before previewing (after a blocked spill, find the cause first).");
      const r = await integSyncApi(u, c, { preview: true });
      const rid = integStartRun(c, "preview", u);
      integFinishRun(c, rid, "ok", {}, [JSON.stringify(r.preview)], "Preview (nothing stored)");
      return `/integrations/connectors/${id}?preview=${rid}#preview`;
    }
    throw new Error("Unknown action.");
  });
}

export async function integImportAction(fd: FormData) {
  moduleForm("integrations");
  await handle(fd, async (u) => {
    const c = integConnector(n(fd, "connector_id"));
    if (!c) throw new Error("Connector not found.");
    integCanImport(u, c);
    if (!c.enabled) throw new Error("The connector is disabled.");
    const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) throw new Error("Choose a file.");
    if (files.reduce((a, f) => a + f.size, 0) > 300 * 1024 * 1024) throw new Error("Files are larger than 300 MB in total; large artifacts belong in controlled storage, recorded as evidence references.");
    const up = await Promise.all(files.map(async (f) => ({ name: path.basename(f.name), data: Buffer.from(await f.arrayBuffer()) })));
    const r = integImportFiles(u, c, up, { preview: s(fd, "mode") === "preview", force: !!fd.get("force") });
    audit(u, r.preview ? "Previewed integration import" : "Imported into integration connector", { system: c.system_id ?? undefined, entity: "integ_connector", id: c.id,
      details: { files: up.map((f) => f.name).slice(0, 20), force: !!fd.get("force") || undefined, result: r.preview ? undefined : (r.message ?? "").slice(0, 300) } });
    if (r.preview) {
      const rid = integStartRun(c, "preview", u, { name: up.map((f) => f.name).join(", ").slice(0, 200), sha256: "" });
      integFinishRun(c, rid, "ok", {}, [JSON.stringify(r.preview)], "Preview (nothing stored)");
      return `/integrations/connectors/${c.id}?preview=${rid}#preview`;
    }
    return r.message ?? "Imported.";
  });
}

/** POA&M items from integration findings: raise one, raise all matching on a system, or complete verified ones. */
export async function integPoamAction(fd: FormData) {
  moduleForm("integrations");
  await handle(fd, (u) => {
    const op = s(fd, "op");
    if (op === "raise") {
      const fid = n(fd, "finding_id");
      const sid = get<{ system_id: number | null }>("SELECT system_id FROM integ_findings WHERE id = ?", fid)?.system_id;
      if (!sid) throw new Error("Assign the finding's asset to a system before raising a POA&M item.");
      assertRole(u, sid, [...EDITOR_ROLES, "SCA"], "create POA&M items");
      const r = integRaisePoams(u, sid, [fid]);
      if (r.skipped.length) throw new Error(`Not raised: ${r.skipped[0].replace(/^#\d+: /, "")}`);
      return r.made ? "POA&M item created and linked." : `The linked POA&M item was refreshed.${r.severityKept.length ? " The finding is now scored lower; the item keeps its severity until someone who may lower it does so on the item." : ""}`;
    }
    const sid = n(fd, "system_id");
    if (!sid) throw new Error("Choose a system.");
    if (op === "bulk") {
      assertRole(u, sid, [...EDITOR_ROLES, "SCA"], "create POA&M items");
      const type = ["vulnerability", "configuration"].includes(s(fd, "type")) ? s(fd, "type") : undefined;
      const min = (["critical", "high", "medium", "low", "info"] as const).find((x) => x === s(fd, "min"));
      const ids = integRaisable(sid, { type, minSeverity: min });
      if (!ids.length) return "No findings to raise: every matching finding already has a live POA&M item.";
      const r = integRaisePoams(u, sid, ids);
      return `${r.made} POA&M item(s) created and linked, one per finding${r.skipped.length ? `; ${r.skipped.length} skipped (${r.skipped.slice(0, 3).join("; ")})` : ""}.`;
    }
    if (op === "complete") {
      assertRole(u, sid, ["ISSM", "ISSO", "SO"], "close POA&M items");
      const r = integCompleteVerified(u, sid);
      return `${r.done.length} POA&M item(s) marked Completed${r.requested.length ? `; ${r.requested.length} sent to the ISSM or SCA for closure validation` : ""}${r.decide.length ? `; ${r.decide.length} need a decision because the finding is not verified closed: ${r.decide.slice(0, 5).join(", ")}` : ""}.`;
    }
    throw new Error("Unknown action.");
  });
}

/** Record configuration checks from every connected tool, rolled up to controls, as a continuous monitoring assessment. */
export async function integControlsAssessment(fd: FormData) {
  moduleForm("integrations");
  await handle(fd, (u) => {
    const id = sysId(fd); assertRole(u, id, ["SCA", "ISSM"], "record tool results as an assessment");
    const rev = revFor(id);
    const selected = new Set(systemControls(id).filter((r) => r.included).map((r) => r.control_id));
    const r = integControlResults(id);
    const rows = r.rows.map((x) => ({ ...x, cid: withRev(rev, x.control) })).filter((x) => x.result && selected.has(x.cid));
    if (!rows.length) throw new Error("No selected control has reviewed configuration checks from the connected tools yet (controls with only Not Reviewed checks are skipped).");
    const aid = tx(() => {
      const a = Number(run("INSERT INTO assessments(system_id, name, kind, status, assessor_id, start_date, end_date, scope, methodology, control_ids) VALUES (?,?,?,?,?,date('now'),date('now'),?,?,?)",
        id, `Security tool configuration review ${new Date().toISOString().slice(0, 10)}`, "Continuous Monitoring", "In Progress", u.id,
        `${r.checks} current configuration check(s) from connected security tools (SCAP/XCCDF results and STIG checklists); ${r.noCci + r.otherRev} could not be mapped to this system's controls.`,
        "Automated roll-up of configuration check results to SP 800-53 controls through the DISA CCI list. A control is Other Than Satisfied when any mapped check is open; checks a source no longer reports are left out.",
        JSON.stringify(rows.map((x) => x.cid))).lastInsertRowid);
      for (const x of rows) {
        const ots = x.result === "Other Than Satisfied";
        const lines = x.open.slice(0, 25).map((o) => `${o.rule ?? ""} ${o.title} (${o.asset ?? "no asset"}; integration finding #${o.id})`.trim());
        run("INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding, severity, assessed_by) VALUES (?,?,?,?,?,?,?,?,?)",
          a, x.cid, "", x.result!, "Test", `Security tool checks (${x.sources.join(", ")}): ${x.total} mapped, ${x.open.length} open, ${x.pass} passed, ${x.na} not applicable, ${x.notReviewed} not reviewed.`,
          ots ? `${x.open.length} open check(s):\n${lines.join("\n")}${x.open.length > 25 ? `\n…and ${x.open.length - 25} more` : ""}` : "", ots ? integRollupSeverity(x) : null, u.id);
      }
      return a;
    });
    audit(u, "Recorded security tool results as assessment", { system: id, entity: "assessment", id: aid, details: { controls: rows.length } });
    return `/systems/${id}/assess/${aid}?ok=${encodeURIComponent("Tool results recorded. Review, then mark the assessment Complete to update control status.")}`;
  });
}

/** Escalate security tool alerts into an incident record: a new one (category chosen by the person) or an open one. */
export async function integIncidentAction(fd: FormData) {
  moduleForm("integrations");
  await handle(fd, (u) => escalateFromForm(u, fd, s(fd, "op")));
}

/** Escalation from a form: "attach" adds the selected alerts to an open incident; anything else records a new one. */
function escalateFromForm(u: User, fd: FormData, op: string) {
    const sid = n(fd, "system_id");
    const fids = [...new Set(fd.getAll("finding_id").map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 200);
    if (!sid) throw new Error("Choose a system.");
    if (!fids.length) throw new Error("Select at least one alert.");
    const skippedText = (sk: string[]) => (sk.length ? `; ${sk.length} not linked (${sk.slice(0, 3).join("; ")})` : "");
    if (op === "attach") {
      const iid = n(fd, "incident_id");
      if (!iid) throw new Error("Choose an open incident.");
      const r = integEscalateAttach(u, sid, fids, iid);
      return `${r.linked} alert(s) linked to incident #${iid}${skippedText(r.skipped)}.`;
    }
    // Blank fields are filled from the selected alerts; the category, impact and PII flag always come from the form.
    const d = integDraftFor(sid, fids);
    const x = { ...incidentInput(fd), ...(s(fd, "detected_at") ? {} : { detected_at: formTime(d.detected_at ?? "") }) };
    const r = integEscalateNew(u, sid, fids, { ...x, title: x.title.trim() || d.title, description: x.description.trim() || d.description, affected: x.affected.trim() || d.affected });
    return `/systems/${sid}/incidents/${r.id}?ok=${encodeURIComponent(`Incident recorded from ${r.linked} alert(s)${skippedText(r.skipped)}. Check the category: the reporting deadline follows it.`)}`;
}

/**
 * The same decisions as on a finding's page, for findings selected on a system's list. Each finding is checked on its own
 * (role, status, open observations, a future expiry), and the result says which were skipped and why.
 */
export async function integBulkAction(fd: FormData) {
  moduleForm("integrations");
  await handle(fd, (u) => {
    const sid = n(fd, "system_id");
    const op = s(fd, "bulk_op");
    const fids = [...new Set(fd.getAll("finding_id").map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 500);
    if (!sid) throw new Error("Choose a system first.");
    if (!fids.length) throw new Error("Select at least one finding.");
    // The list's one form also carries the alert escalation, so its buttons all come here.
    if (op === "new" || op === "attach") return escalateFromForm(u, fd, op);
    if (op === "poam") {
      assertRole(u, sid, [...EDITOR_ROLES, "SCA"], "create POA&M items");
      const r = integRaisePoams(u, sid, fids);
      return `${r.made} POA&M item(s) created${r.refreshed ? `, ${r.refreshed} refreshed` : ""}${r.severityKept.length ? ` (${r.severityKept.length} kept their higher severity: ${r.severityKept.slice(0, 5).map((x) => `#${x}`).join(", ")})` : ""}${r.skipped.length ? `; ${r.skipped.length} skipped (${r.skipped.slice(0, 3).join("; ")})` : ""}.`;
    }
    if (!["assign", "exception", "false-positive", "verify"].includes(op)) throw new Error("Choose an action.");
    const date = (k: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error("Enter a valid date."); } };
    const x = { note: s(fd, "bulk_note"), until: date("bulk_until"), owner: n(fd, "bulk_owner") || null, due: date("bulk_due") };
    let done = 0;
    const skipped: string[] = [];
    for (const fid of fids) {
      const f = get<{ system_id: number | null }>("SELECT system_id FROM integ_findings WHERE id = ?", fid);
      if (!f || f.system_id !== sid) { skipped.push(`#${fid}: not on this system`); continue; }
      try { integDecide(u, fid, op, x); done++; } catch (e) { skipped.push(`#${fid}: ${msg(e).replace(/\.$/, "")}`); }
    }
    const verb = { assign: "assigned", exception: "given an exception", "false-positive": "marked false positive", verify: "verified closed" }[op];
    if (!done) throw new Error(`No finding was ${verb}: ${skipped.slice(0, 3).join("; ")}`);
    return `${done} finding(s) ${verb}${skipped.length ? `; ${skipped.length} skipped (${skipped.slice(0, 3).join("; ")}${skipped.length > 3 ? "; …" : ""})` : ""}.`;
  });
}

export async function integFindingAction(fd: FormData) {
  moduleForm("integrations");
  await handle(fd, (u) => {
    const date = (k: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error("Enter a valid date."); } };
    return integDecide(u, n(fd, "finding_id"), s(fd, "op"), { note: s(fd, "note"), until: date("until"), owner: n(fd, "owner_id") || null, due: date("due_date") });
  });
}

export async function integAssetAction(fd: FormData) {
  moduleForm("integrations");
  await handle(fd, (u) => {
    const id = n(fd, "asset_id");
    if (s(fd, "op") === "merge") { integMerge(u, id, n(fd, "into")); return `/integrations/assets/${n(fd, "into")}?ok=Assets+merged.`; }
    if (s(fd, "op") === "separate") {
      const idents = fd.getAll("ident").map(String).map((v) => { const i = v.indexOf("|"); return { kind: v.slice(0, i), value: decodeURIComponent(v.slice(i + 1)) }; }).filter((i) => i.kind && i.value);
      const to = integSeparate(u, id, { obsIds: fd.getAll("obs_id").map(Number).filter((x) => Number.isInteger(x) && x > 0), sources: fd.getAll("source").map(String), idents, into: n(fd, "into") || null, newName: s(fd, "new_name") });
      return `/integrations/assets/${to}?ok=${encodeURIComponent("Records separated. Later imports that carry the moved identifiers match this asset.")}`;
    }
    integSetAsset(u, id, { system_id: n(fd, "system_id") || null, owner: n(fd, "owner_id") || null, reviewed: !!fd.get("reviewed") });
    return "Asset saved.";
  });
}

/** Analyst entries (forensics, malware analysis, narrative reports) and references to large artifacts. */
export async function integAnalystAction(fd: FormData) {
  moduleForm("integrations");
  await handle(fd, (u) => {
    const sid = n(fd, "system_id") || null;
    if (!u.is_admin && (!sid || !hasRole(u, sid, [...EDITOR_ROLES, "SCA"]))) throw new Error("Choose a system where you hold an editor or SCA role.");
    if (s(fd, "op") === "evidence") {
      if (!s(fd, "name") || !s(fd, "location")) throw new Error("Give the artifact a name and where it is stored.");
      const h = s(fd, "sha256").toLowerCase();
      if (h && !/^[0-9a-f]{64}$/.test(h)) throw new Error("SHA-256 is 64 hexadecimal characters.");
      assertEntryMarking(u, { name: "Evidence reference", system_id: sid }, s(fd, "marking"), "The evidence reference");
      screenRecords(u, { name: "Evidence reference", system_id: sid }, "an evidence reference (its text is not repeated)", [s(fd, "name"), s(fd, "location"), String(fd.get("notes") ?? "")]);
      const id = Number(run("INSERT INTO integ_evidence(system_id, kind, name, location, sha256, size_bytes, marking, notes, created_by) VALUES (?,?,?,?,?,?,?,?,?)",
        sid, pickOne(fd, "kind", EVIDENCE_KINDS, "Kind", "Other"), s(fd, "name").slice(0, 300), s(fd, "location").slice(0, 1000), h || null, n(fd, "size_bytes") || null, s(fd, "marking"), String(fd.get("notes") ?? "").slice(0, 4000), u.id).lastInsertRowid);
      audit(u, "Recorded evidence reference", { system: sid, entity: "integ_evidence", id, details: { name: s(fd, "name"), kind: s(fd, "kind"), sha256: h || undefined } });
      return "Evidence reference recorded.";
    }
    if (!s(fd, "title")) throw new Error("Give the finding a title.");
    // Each entry carries its own handling marking (the analyst connector is shared by every entry on the system).
    const marking = s(fd, "marking");
    assertEntryMarking(u, { name: "Analyst entry", system_id: sid }, marking, "The analyst entry");
    const c = { ...integAnalystConnector(u, sid), marking };
    screenRecords(u, { name: "Analyst entry", system_id: sid }, "an analyst entry (its text is not repeated)", [...fd.entries()].filter(([k]) => !k.startsWith("$")).map(([, v]) => String(v)));
    const rid = integStartRun(c, "import", u);
    const sev = s(fd, "severity"), type = s(fd, "type");
    const b = integFromAnalyst({
      type: (["vulnerability", "configuration", "alert", "incident"].includes(type) ? type : "vulnerability") as "vulnerability", title: s(fd, "title").slice(0, 300), description: String(fd.get("description") ?? "").slice(0, 8000),
      severity: (["critical", "high", "medium", "low", "info"].includes(sev) ? sev : null) as "high" | null, host: s(fd, "host") || null, ip: s(fd, "ip") || null, cves: s(fd, "cves"), tool: s(fd, "tool"), reference: s(fd, "reference") || null, narrative: !!fd.get("narrative"),
    }, s(fd, "tool") || "Analyst entry");
    const counts = integIngest(c, rid, s(fd, "tool") ? `analyst:${s(fd, "tool").toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : "analyst", b);
    integFinishRun(c, rid, "ok", counts, b.warnings, s(fd, "title").slice(0, 120));
    return fd.get("narrative") ? "Entry recorded and marked for review (from a narrative report)." : "Entry recorded.";
  });
}

/** Spillage response (IR-9): search stored data for the indicators or one-off terms; the terms stay in server memory. */
export async function integSpillSearchAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const id = startSweep(a, s(fd, "mode") === "custom" ? "custom" : "configured", String(fd.get("terms") ?? ""));
    return `/integrations/spillage?r=${id}`;
  });
}

/** Redact what the search found, after a typed confirmation. */
export async function integSpillRedactAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const r = redactSweep(a, s(fd, "sweep"), s(fd, "confirm"));
    const msg = `Redacted ${r.total} record(s).${Object.keys(r.reportOnly).length ? ` ${Object.values(r.reportOnly).reduce((x, n) => x + n, 0)} match(es) in report-only places were left for your procedure.` : ""}${r.walTruncated ? "" : " The database log could not be truncated while in use; it is truncated at the next checkpoint."}${r.backups ? ` ${r.backups} backup(s) were made before this and may still hold the data.` : ""}`;
    return `/integrations/spillage?ok=${encodeURIComponent(msg)}`;
  });
}

/** The handling boundary: markings this instance may hold, and spillage indicators screened on every import. */
export async function integHandlingAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const r = saveHandling(a, String(fd.get("markings") ?? ""), String(fd.get("indicators") ?? ""));
    return `Handling boundary saved: ${r.markings.length ? `${r.markings.length} authorized marking(s)` : "markings not enforced"}, ${r.indicators.length} spillage indicator(s).`;
  });
}

/** Run the daily finding maintenance now (lapse expired exceptions, re-score overdue findings). */
export async function integMaintenanceAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const r = integDailyMaintenance(a, true)!;
    return `Maintenance run: ${r.lapsed} expired exception(s) lapsed, ${r.refreshed} overdue finding(s) re-scored${r.pruned ? `, ${r.pruned.findings} settled finding(s) and ${r.pruned.runs} run log(s) past retention removed` : ""}.`;
  });
}

export async function integSettingsAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const d = n(fd, "raw_days");
    if (!Number.isInteger(d) || d < 30 || d > 3650) throw new Error("Keep raw source records for 30 to 3,650 days.");
    const hs = s(fd, "history_days"), h = hs ? Number(hs) : null;
    if (h !== null && (!Number.isInteger(h) || h < 90 || h > 3650)) throw new Error("Keep integration history for 90 to 3,650 days, or leave it blank to keep everything.");
    if (h !== null && h < d) throw new Error("Keep history at least as long as raw source records.");
    if (fd.get("check_only") === "on" && h !== null) { const p = integPruneHistory(a, h, false); return `Check only, nothing changed: at ${h} days, ${p.findings} settled finding(s) with ${p.observations} observation(s), and ${p.runs} run log(s), would be removed.`; }
    setSetting("integ_raw_days", String(d)); setSetting("integ_history_days", h === null ? "" : String(h));
    audit(a, "Changed integration retention", { details: { raw_days: d, history_days: h } });
    return h === null ? "Retention saved. Integration history is kept indefinitely." : "Retention saved. Settled history past the period is removed at the next daily maintenance.";
  });
}

/* ---------- NIST SP 800-171 and CMMC assessments ---------- */

const FW_EDIT: RoleId[] = [...EDITOR_ROLES, "SCA"];
const FW_MANAGE: RoleId[] = ["ISSM", "SO"];

/** The assessment named in the form, after checking the user may act on its system. */
function fwFor(u: User, fd: FormData, roles: RoleId[], what: string): FwAssessment {
  const a = fwAssessment(n(fd, "aid"));
  if (!a || !canView(u, a.system_id)) throw new Error("Assessment not found.");
  assertRole(u, a.system_id, roles, what);
  return a;
}
const fwMeta = (fd: FormData) => ({ name: s(fd, "name"), scope: s(fd, "scope"), cage_codes: s(fd, "cage_codes"), assessor: s(fd, "assessor"), assessment_uid: s(fd, "assessment_uid"), ssp_ref: s(fd, "ssp_ref") });
const fwPath = (a: { id: number; system_id: number }) => `/systems/${a.system_id}/frameworks/${a.id}`;

export async function fwCreateAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    const sid = sysId(fd);
    assertRole(u, sid, FW_EDIT, "start an assessment");
    const id = createFwAssessment(u, sid, s(fd, "target"), fwMeta(fd), n(fd, "from") || null);
    return `/systems/${sid}/frameworks/${id}?ok=${encodeURIComponent("Assessment started.")}`;
  });
}

export async function fwMetaAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => { updateFwMeta(u, fwFor(u, fd, FW_EDIT, "edit the assessment"), fwMeta(fd)); return "Details saved."; });
}

/** Requirement-level results from the assessment's list (quick entry). */
export async function fwQuickAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    const a = fwFor(u, fd, FW_EDIT, "record results");
    const ids = fd.getAll("q").map(String);
    const r = saveFwQuick(u, a, ids.map((req) => ({ req, result: s(fd, `r:${req}`), partial: fd.get(`p:${req}`) === "on" })));
    // "Save and confirm": what changed is saved (which confirms it); the carried-forward results left as they were are confirmed.
    const confirmed = s(fd, "op") === "confirm" ? confirmFwCarried(u, a, fd.getAll("cf").map(String)) : 0;
    return `${r.changed} result(s) saved${confirmed ? `, ${confirmed} carried-forward result(s) confirmed` : ""}.${r.skipped.length ? ` Not changed: ${r.skipped.slice(0, 5).join("; ")}${r.skipped.length > 5 ? `; and ${r.skipped.length - 5} more` : ""}.` : ""}`;
  });
}

/** One requirement, with its objectives, notes and evidence. "Save and next" moves on to the next requirement. */
export async function fwResultAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    const a = fwFor(u, fd, FW_EDIT, "record results");
    const req = s(fd, "req");
    // With an external assessor assigned, staff link evidence only; the results, objectives and notes are the assessor's.
    if (fwResultsOwned(a.id)) { saveFwEvidence(u, a, req, fd.getAll("art").map(Number)); return `Evidence for ${req} saved.`; }
    const objectives: Record<string, string> = {};
    for (const [k, v] of fd.entries()) if (k.startsWith("o:") && String(v)) objectives[k.slice(2)] = String(v);
    // A requirement result left as it was loaded gives way to the objectives; one the user changed must agree with them.
    const chosen = s(fd, "result"), untouched = chosen === s(fd, "prev_result");
    const r = saveFwResult(u, a, req, { result: Object.keys(objectives).length && untouched ? "" : chosen, partial: fd.get("partial") === "on", objectives, note: s(fd, "note"), artifact_ids: fd.getAll("art").map(Number) });
    const msg = `${req}: ${r ?? "not assessed"}.`;
    const next = s(fd, "next");
    return next && fd.get("go") === "next" ? `${fwPath(a)}/${encodeURIComponent(next)}?ok=${encodeURIComponent(`Saved. ${msg}`)}` : `Saved. ${msg}`;
  });
}

/** The message for a results import: what changed (or would), and what was left alone. */
function importMessage(r: ReturnType<typeof importFwResults>, apply: boolean) {
  const list = (xs: string[]) => xs.slice(0, 4).join("; ") + (xs.length > 4 ? `; and ${xs.length - 4} more` : "");
  const what = `${r.results} result(s), ${r.objectives} objective result(s) and ${r.notes} note(s)`;
  return `${apply ? `Imported ${r.read} row(s): ${what} changed.` : `Check only: ${r.read} row(s) read; ${what} would change${r.changes.some((c) => c.resultChange) ? ` (${list(r.changes.filter((c) => c.resultChange).map((c) => `${c.req} to ${c.result ?? "not assessed"}`))})` : ""}. Clear "Check only" to import.`}`
    + (r.problems.length ? ` Problems: ${list(r.problems)}.` : "") + (r.skipped.length ? ` Left alone: ${list(r.skipped)}.` : "");
}
async function importFile(fd: FormData) {
  const f = fd.get("file");
  if (!(f instanceof File) || !f.size) throw new Error("Choose a .csv, .tsv or .xlsx file.");
  if (f.size > 10 * 1024 * 1024) throw new Error("File is larger than 10 MB.");
  return { name: f.name, data: Buffer.from(await f.arrayBuffer()), apply: fd.get("check") !== "on" };
}

/** Results from a spreadsheet: check only unless the box is cleared. */
export async function fwImportAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, async (u) => {
    const a = fwFor(u, fd, FW_EDIT, "import results");
    const f = await importFile(fd);
    return importMessage(importFwResults(u, a, f.name, f.data, f.apply), f.apply);
  });
}

/** The assessor's findings from a spreadsheet, into their own assessment. */
export async function c3paoImportAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, async (u) => {
    const a = c3paoFor(u, fd);
    const f = await importFile(fd);
    return importMessage(importFwResults(u, a, f.name, f.data, f.apply), f.apply);
  }, { who: "assessor" });
}

export async function fwCompleteAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    const label = completeFwAssessment(u, fwFor(u, fd, FW_EDIT, "complete the assessment"), s(fd, "assessed_on"), optDate(fd, "status_date", "Status date"));
    return `Assessment completed: ${label}.`;
  });
}

export async function fwStatusDateAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => { setFwStatusDate(u, fwFor(u, fd, FW_EDIT, "record the status date"), s(fd, "status_date")); return "CMMC Status Date recorded."; });
}

export async function fwCloseoutAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => { closeoutFwAssessment(u, fwFor(u, fd, FW_EDIT, "record the POA&M closeout"), s(fd, "closeout_on")); return "POA&M closeout recorded: the status is now Final."; });
}

export async function fwAffirmAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    recordFwAffirmation(u, fwFor(u, fd, FW_MANAGE, "record an affirmation"), { affirmed_on: s(fd, "affirmed_on"), occasion: s(fd, "occasion"), official: s(fd, "official"), official_title: s(fd, "official_title"), contact: s(fd, "contact") });
    return "Affirmation recorded.";
  });
}

export async function fwReopenAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => { reopenFwAssessment(u, fwFor(u, fd, FW_MANAGE, "reopen the assessment"), s(fd, "reason")); return "Assessment reopened."; });
}

export async function fwDeleteAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    const a = fwFor(u, fd, FW_MANAGE, "delete the assessment");
    deleteFwAssessment(u, a);
    return `/systems/${a.system_id}/frameworks?ok=${encodeURIComponent("Assessment deleted.")}`;
  });
}

/** External assessors on a C3PAO or DIBCAC assessment: assign one (creating their account), or end their access. */
export async function fwAssessorAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    const a = fwFor(u, fd, FW_MANAGE, "assign external assessors");
    if (s(fd, "op") === "remove") { removeAssessor(u, a, n(fd, "user_id")); return "Assessor removed. Their access to the assessment has ended."; }
    const r = addAssessor(u, a, { username: s(fd, "username"), display_name: s(fd, "display_name"), email: s(fd, "email"), external_org: s(fd, "external_org"), password: String(fd.get("password") ?? ""), until: s(fd, "until") });
    return r.created ? `Account ${r.username} created and assigned. Give the assessor the password you set; they sign in at the usual page and see only this assessment.` : `${r.username} assigned.`;
  });
}

/** The CMMC Assessment Process milestones of a C3PAO or DIBCAC assessment, from one form (staff or its assessor). */
const capForm = (fd: FormData) => fd.getAll("ck").map(String).map((key) => ({ key, planned_on: s(fd, `cp:${key}`), done_on: s(fd, `cd:${key}`), owner: s(fd, `co:${key}`), note: s(fd, `cn:${key}`) }));
export async function fwCapAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    const a = fwFor(u, fd, FW_EDIT, "track the assessment process");
    if (!takesAssessor(a)) throw new Error("The assessment process is tracked for Level 2 (C3PAO) and Level 3 (DIBCAC) assessments.");
    const n = saveCapMilestones(u, a, capForm(fd));
    return n ? `${n} milestone(s) saved.` : "Nothing changed.";
  });
}

/* ---------- the external assessor's pages (/c3pao) ---------- */

/** The assessment named in the form, if this external assessor is assigned to it now. */
function c3paoFor(u: User, fd: FormData): FwAssessment {
  const a = assignedAssessment(u, n(fd, "aid"));
  if (!a) throw new Error("Assessment not found.");
  return a;
}
const c3paoPath = (a: { id: number }) => `/c3pao/${a.id}`;

export async function c3paoResultAction(fd: FormData) {
  await handle(fd, (u) => {
    const a = c3paoFor(u, fd);
    const req = s(fd, "req");
    const objectives: Record<string, string> = {};
    for (const [k, v] of fd.entries()) if (k.startsWith("o:") && String(v)) objectives[k.slice(2)] = String(v);
    const chosen = s(fd, "result"), untouched = chosen === s(fd, "prev_result");
    const r = saveFwResult(u, a, req, { result: Object.keys(objectives).length && untouched ? "" : chosen, partial: fd.get("partial") === "on", objectives, note: s(fd, "note"), artifact_ids: [] });
    const msg = `${req}: ${r ?? "not assessed"}.`;
    const next = s(fd, "next");
    return next && fd.get("go") === "next" ? `${c3paoPath(a)}/${encodeURIComponent(next)}?ok=${encodeURIComponent(`Saved. ${msg}`)}` : `Saved. ${msg}`;
  }, { who: "assessor" });
}

export async function c3paoCapAction(fd: FormData) {
  await handle(fd, (u) => {
    const n = saveCapMilestones(u, c3paoFor(u, fd), capForm(fd));
    return n ? `${n} milestone(s) saved.` : "Nothing changed.";
  }, { who: "assessor" });
}

export async function c3paoQuickAction(fd: FormData) {
  await handle(fd, (u) => {
    const a = c3paoFor(u, fd);
    const ids = fd.getAll("q").map(String);
    const r = saveFwQuick(u, a, ids.map((req) => ({ req, result: s(fd, `r:${req}`), partial: fd.get(`p:${req}`) === "on" })));
    const confirmed = s(fd, "op") === "confirm" ? confirmFwCarried(u, a, fd.getAll("cf").map(String)) : 0;
    return `${r.changed} result(s) saved${confirmed ? `, ${confirmed} carried-forward result(s) confirmed` : ""}.${r.skipped.length ? ` Not changed: ${r.skipped.slice(0, 5).join("; ")}${r.skipped.length > 5 ? `; and ${r.skipped.length - 5} more` : ""}.` : ""}`;
  }, { who: "assessor" });
}

/** CMMC scoping (32 CFR 170.19): asset categories, or how services count as External Service Providers. */
export async function fwScopeAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    const sid = sysId(fd);
    assertRole(u, sid, EDITOR_ROLES, "record the CMMC scope");
    if (s(fd, "section") === "esp") {
      const n = saveCmmcEsps(u, sid, fd.getAll("e").map(Number).map((id) => ({ id, csp: fd.get(`csp:${id}`) === "on", data: s(fd, `data:${id}`), fedramp: s(fd, `fr:${id}`), crm: fd.get(`crm:${id}`) === "on" })));
      return `${n} service(s) updated.`;
    }
    const n = saveCmmcScope(u, sid, fd.getAll("c").map(Number).map((id) => ({ id, category: s(fd, `cat:${id}`), specialized: s(fd, `sp:${id}`), note: s(fd, `note:${id}`), diagram: fd.get(`dg:${id}`) === "on" })));
    return `${n} asset(s) updated.`;
  });
}

/** The SP 800-171 system security plan: save entries, draft Rev 3 text from SP 800-53 statements, or publish a version. */
export async function fwSspAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    const sid = sysId(fd), rev = s(fd, "rev"), op = s(fd, "op");
    if (!isSspRev(rev)) throw new Error("Choose Rev 2 or Rev 3.");
    if (op === "publish") {
      assertRole(u, sid, FW_MANAGE, "publish the system security plan");
      const r = publishSsp171(u, sid, rev, { title: s(fd, "title"), version: s(fd, "version"), published_on: s(fd, "published_on"), approved_by: s(fd, "approved_by") });
      return `Version published. SHA-256 ${r.sha256.slice(0, 16)}…`;
    }
    assertRole(u, sid, EDITOR_ROLES, "edit the system security plan");
    if (op === "odp-org") {
      if (rev !== "r3") throw new Error("Parameters belong to the Rev 3 plan.");
      const n = fillOdpsFromOrg(u, sid);
      return n ? `${n} parameter value(s) filled from the organization's values. Review them for this system.` : "Nothing to fill: every parameter the organization has a value for already has one here.";
    }
    if (op === "draft-r2") {
      if (rev !== "r3") throw new Error("Drafting from the Rev 2 plan fills the Rev 3 plan.");
      const n = draftSsp171FromRev2(u, sid);
      return n ? `Drafted ${n} Rev 3 description(s) from the Rev 2 plan. Review each one against the Rev 3 wording and set its status.` : "Nothing to draft: every Rev 3 requirement already has a description, or the matching Rev 2 entries are empty.";
    }
    if (op === "draft") {
      if (rev !== "r3") throw new Error("Drafting from SP 800-53 statements is available for Rev 3, which names its source controls.");
      const n = draftSsp171Rev3(u, sid);
      return n ? `Drafted ${n} description(s) from SP 800-53 implementation statements. Review each one and set its status.` : "Nothing to draft: every requirement already has a description, or its source controls have no implementation statements.";
    }
    const n = saveSsp171(u, sid, rev, fd.getAll("q").map(String).map((req) => ({ req, status: s(fd, `st:${req}`), statement: String(fd.get(`tx:${req}`) ?? ""), responsible: s(fd, `rs:${req}`),
      provided_by: s(fd, `pb:${req}`), provider_id: Number(fd.get(`pv:${req}`)) || null, planned_date: s(fd, `pd:${req}`) })),
      fd.getAll("o").map(String).map((id) => ({ id, value: s(fd, `ov:${id}`) })));
    const parts = [n.changed ? `${n.changed} requirement(s)` : "", n.params ? `${n.params} parameter value(s)` : ""].filter(Boolean);
    return parts.length ? `${parts.join(" and ")} saved.` : "No changes to save.";
  });
}

/** The organization's values for SP 800-53 parameters (administrators): one family from the form, or a spreadsheet. */
export async function orgParamAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const rev: Rev = s(fd, "rev") === "rev4" ? "rev4" : "rev5";
    if (s(fd, "op") === "import") {
      const f = fd.get("file");
      if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
      if (f.size > 10 * 1024 * 1024) throw new Error("The file is larger than 10 MB.");
      const known = new Set(catalogParams(rev).flatMap((c) => c.params.map((p) => p.id)));
      const { values, errors } = paramsFromRows(readTable(f.name, Buffer.from(await f.arrayBuffer()), hasColumns(/param|odp|identifier/i, /value|assignment/i)).rows, known);
      if (!values.length) throw new Error(errors[0] ?? "No parameter values found.");
      const n = saveOrgParams(a, rev, values, { clearBlank: false });
      return `${n} organization value(s) imported${values.length > n ? `, ${values.length - n} unchanged` : ""}${errors.length ? `. ${errors.length} row(s) skipped: ${errors.slice(0, 2).join(" ").replace(/\.$/, "")}` : ""}.`;
    }
    const n = saveOrgParams(a, rev, fd.getAll("p").map(String).map((id) => ({ id, value: String(fd.get(`pv:${id}`) ?? ""), source: s(fd, "source") })), { clearBlank: true });
    return n ? `${n} organization value(s) saved.` : "No changes to save.";
  });
}

/** Fill a system's blank control parameters from the organization's values. */
export async function fillParamsAction(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit control parameters");
    const r = fillSystemParams(u, id, revFor(id));
    return r.parameters ? `${r.parameters} parameter value(s) filled in ${r.controls} control(s) from the organization's values. Review them for this system.` : "Nothing to fill: every parameter the organization has a value for already has one here.";
  });
}

/** Accreditation program workflows: record an item's values or attestation. */
export async function accredAction(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd), program = s(fd, "program"), item = s(fd, "item");
    const values: Record<string, string> = {};
    for (const [k, v] of fd.entries()) if (k.startsWith("v_") && typeof v === "string") values[k.slice(2)] = v;
    saveItem(u, id, program, item, { values, attested: fd.get("attested") === "on" });
    return "Saved.";
  });
}

/** FedRAMP vulnerability records (VER): open them from detected findings or by hand, and record the evaluation. */
export async function frVulnAction(fd: FormData) {
  moduleForm("fedramp");
  await handle(fd, (u) => {
    const id = sysId(fd), op = s(fd, "op");
    const page = (vid: number, msg: string) => withParam(`/systems/${id}/fedramp/vulns/${vid}`, "ok", msg);
    const time = (k: string) => (s(fd, k) ? formTime(s(fd, k)) : null);
    if (op === "open") return page(openFrVuln(u, id, { source: s(fd, "source") as "scan" | "finding", ref: s(fd, "ref") }), "Record opened. Next: the evaluation.");
    if (op === "open_all") { const k = openAllFrVulns(u, id); return `${k} record(s) opened from current findings.`; }
    if (op === "manual") return page(openFrVuln(u, id, { source: "manual", title: s(fd, "title"), detected_at: formTime(s(fd, "detected_at")), detection_source: s(fd, "detection_source") }), "Record opened. Next: the evaluation.");
    if (op === "link") { const vid = n(fd, "vuln_id"), pid = Number(s(fd, "poam_id").replace(/^#/, "")) || null; linkFrVulnPoam(u, id, vid, pid); return page(vid, pid ? `Linked to POA&M item #${pid}.` : "POA&M link cleared."); }
    if (op === "raise") { const vid = n(fd, "vuln_id"); const pid = raiseFrVulnPoam(u, id, vid); return page(vid, `POA&M item #${pid} raised.`); }
    if (op === "save") {
      const vid = n(fd, "vuln_id");
      const yn = (k: string) => (s(fd, k) === "yes" ? 1 : s(fd, k) === "no" ? 0 : null);
      const num = (k: string) => (s(fd, k) === "" ? null : Number(s(fd, k)));
      saveFrVuln(u, id, vid, { title: s(fd, "title"), detection_source: s(fd, "detection_source"), evaluated_at: time("evaluated_at"), irv: yn("irv"), lev: yn("lev"), pain: num("pain"),
        next_at: time("next_at") ?? (s(fd, "next_date") ? `${s(fd, "next_date")}T00:00:00.000Z` : null), next_rating: num("next_rating"), accepted: fd.get("accepted") ? 1 : 0, acceptance: s(fd, "acceptance"),
        disposition: s(fd, "disposition"), disposed_at: time("disposed_at"), impact: s(fd, "impact"), supplementary: s(fd, "supplementary") });
      return page(vid, "Evaluation saved.");
    }
    throw new Error("Unknown action.");
  });
}

/** Fill a Rev. 5 system's blank control parameters from the FedRAMP Consolidated Rules for 2026. */
export async function fillFrParamsAction(fd: FormData) {
  moduleForm("fedramp");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit control parameters");
    const r = fillFrParams(u, id);
    return r.parameters ? `${r.parameters} parameter value(s) filled in ${r.controls} control(s) from the FedRAMP Consolidated Rules for 2026. Values already set stayed.` : "Nothing to fill: every parameter FedRAMP 2026 gives a value for already has one here.";
  });
}

/** Set a system's control assessment frequencies from its agency baseline (CMS ARS, or DHS 4300A's core controls). */
export async function agencyFrequencyAction(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "set assessment frequencies");
    const r = applyFrequencyPlan(u, id, !!fd.get("lengthen"));
    const n = r.tightened + r.lengthened;
    return n ? `Assessment frequencies set from ${r.source}: ${r.tightened} brought in to its frequency${r.lengthened ? `, ${r.lengthened} lengthened to it` : ""}.` : `Nothing to change: every control already meets ${r.source}'s frequency.`;
  });
}

/** Record how a system handles a FedRAMP 2026 rule or KSI (or clear it). */
export async function frResponseAction(fd: FormData) {
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "record FedRAMP responses");
    const kind = s(fd, "kind") === "KSI" ? "KSI" : "FRR", item = s(fd, "item_id");
    let on: string | null; try { on = isoDate(s(fd, "verified_on")); } catch { throw new Error("Verified on: enter a date."); }
    // KSI tests (one per line) and evidence: chosen artifacts with a type each, and lines "type | description | URL | date" for evidence held elsewhere.
    const tests = s(fd, "tests").split(/\n+/).map((x) => x.trim()).filter(Boolean);
    const evidence = [
      ...fd.getAll("ev_art").map(Number).filter(Boolean).map((aid) => ({ type: s(fd, `ev_type_${aid}`), artifact_id: aid })),
      ...s(fd, "ev_other").split(/\n+/).map((l) => l.split("|").map((c) => c.trim())).filter((c) => c.some(Boolean))
        .map(([type, description, location, date]) => ({ type: type ?? "", description: description ?? "", ...(location ? { location } : {}), ...(date ? { date } : {}) })),
    ];
    const ok = saveFrResponse(u, id, { kind, item_id: item, stance: s(fd, "stance"), explanation: s(fd, "explanation"), cycle: s(fd, "cycle"), verified_by: s(fd, "verified_by"), verified_on: on, tests, evidence });
    return ok ? `${item}: response saved.` : `${item}: nothing to save.`;
  });
}

/** The organization's values for the SP 800-171 Rev 3 parameters (administrators): one family from the form, or a spreadsheet. */
export async function orgOdpAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    if (s(fd, "op") === "import") {
      const f = fd.get("file");
      if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
      if (f.size > 5 * 1024 * 1024) throw new Error("The file is larger than 5 MB.");
      const known = new Set(allOdps().map((o) => o.id));
      const { values, errors } = odpFromRows(readTable(f.name, Buffer.from(await f.arrayBuffer()), hasColumns(/odp|parameter|identifier/i, /value|assignment/i)).rows, known);
      if (!values.length) throw new Error(errors[0] ?? "No parameter values found.");
      const n = saveOrgOdps(a, values, { clearBlank: false });
      return `${n} organization value(s) imported${values.length > n ? `, ${values.length - n} unchanged` : ""}${errors.length ? `. ${errors.length} row(s) skipped: ${errors.slice(0, 2).join(" ").replace(/\.$/, "")}` : ""}.`;
    }
    const n = saveOrgOdps(a, fd.getAll("o").map(String).map((id) => ({ id, value: String(fd.get(`ov:${id}`) ?? ""), source: s(fd, "source") })), { clearBlank: true });
    return n ? `${n} organization value(s) saved.` : "No changes to save.";
  });
}

/** The organization's Affirming Official and CAGE codes (administrators). */
export async function fwDefaultsAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    saveFwDefaults(a, { official: s(fd, "official"), official_title: s(fd, "official_title"), contact: s(fd, "contact"), cage_codes: s(fd, "cage_codes") });
    return "Defaults saved.";
  });
}

/* ---------- Reciprocity ---------- */

export async function reciprocityAction(fd: FormData) {
  await handle(fd, (u) => {
    const sid = sysId(fd);
    assertRole(u, sid, ["ISSM", "SO", "ISSO", "AO", "AODR"], "record reciprocity");
    const id = n(fd, "reciprocity_id") || null;
    saveReciprocity(u, sid, id, { organization: s(fd, "organization"), poc: s(fd, "poc"), status: s(fd, "status"), requested_on: s(fd, "requested_on"), decided_on: s(fd, "decided_on"),
      expires_on: s(fd, "expires_on"), basis: s(fd, "basis"), conditions: s(fd, "conditions"), notes: s(fd, "notes") });
    return id ? "Reciprocity updated." : "Organization recorded.";
  });
}

/* ---------- Conditions of authorization ---------- */

export async function atoConditionAction(fd: FormData) {
  await handle(fd, (u) => {
    const op = s(fd, "op");
    if (op === "add") {
      const sid = sysId(fd);
      assertRole(u, sid, ["ISSM", "SO", "AO", "AODR"], "add a condition of authorization");
      addAtoCondition(u, sid, { text: s(fd, "text"), due_date: s(fd, "due_date"), owner_id: n(fd, "owner_id") || null });
      return "Condition added.";
    }
    updateAtoCondition(u, n(fd, "condition_id"), op, { evidence: s(fd, "evidence"), due_date: s(fd, "due_date"), owner_id: n(fd, "owner_id") || null, on: s(fd, "on") });
    return op === "met" ? "Condition recorded as met." : op === "waive" ? "Condition waived." : op === "reopen" ? "Condition reopened." : "Condition updated.";
  });
}

/* ---------- Contracts ---------- */

const contractInput = (fd: FormData) => ({ number: s(fd, "number"), title: s(fd, "title"), customer: s(fd, "customer"), target: s(fd, "target"), handles: s(fd, "handles"),
  starts_on: s(fd, "starts_on"), ends_on: s(fd, "ends_on"), cage_codes: s(fd, "cage_codes"), notes: s(fd, "notes") });

/** Contracts are kept by administrators; ISSMs and system owners link their systems. */
export async function contractAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, async (u) => {
    const op = s(fd, "op"), id = n(fd, "contract_id") || null;
    if (op === "link" || op === "unlink") {
      if (!id) throw new Error("Contract not found.");
      const sid = n(fd, "system_id");
      if (op === "unlink") { unlinkContractSystem(u, id, sid); return "System unlinked. Its required frameworks are unchanged; remove one on its Frameworks tab if no contract needs it."; }
      const required = linkContractSystem(u, id, sid);
      return required ? "System linked, and the contract's CMMC level is now required on it." : "System linked.";
    }
    const a = await requireAdmin();
    if (op === "delete") {
      if (fd.get("confirm") !== "on") throw new Error("Tick the box to confirm.");
      return `Contract ${deleteContract(a, id!)} deleted. Its systems keep their required frameworks.`;
    }
    if (op === "sub-delete") return `${deleteContractSub(a, id!, n(fd, "sub_id"))} removed from the contract.`;
    if (op === "sub-save") {
      const subId = n(fd, "sub_id") || null;
      saveContractSub(a, id!, subId, { name: s(fd, "name"), cage: s(fd, "cage"), handles: s(fd, "handles"), required: s(fd, "required"), status: s(fd, "status"), conditional: fd.get("conditional") === "on",
        status_date: s(fd, "status_date"), uid: s(fd, "uid"), affirmed_on: s(fd, "affirmed_on"), verified_on: s(fd, "verified_on"), poc: s(fd, "poc"), notes: s(fd, "notes") });
      return subId ? "Subcontractor saved." : "Subcontractor added.";
    }
    saveContract(a, id, contractInput(fd));
    return id ? "Contract saved." : "Contract added.";
  });
}

/** Require one framework on several systems from the cross-system view. */
export async function fwRequireBulkAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    const r = requireFwOnSystems(u, fd.getAll("sys").map(Number), s(fd, "target"), s(fd, "basis"), (id) => hasRole(u, id, FW_MANAGE));
    return `${r.label} is now required on ${r.added.length} system(s).${r.already.length ? ` ${r.already.length} already required it and kept their own reason.` : ""}${r.refused.length ? ` ${r.refused.length} skipped: you need the ISSM or system owner role there.` : ""}`;
  });
}

/** The frameworks a system must meet: an ISSM or system owner records each one and why. */
export async function fwRequireAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    const sid = sysId(fd);
    assertRole(u, sid, FW_MANAGE, "set the frameworks this system must meet");
    if (s(fd, "op") === "remove") return `${removeRequiredFramework(u, sid, s(fd, "target"))} is no longer required for this system.`;
    return `${setRequiredFramework(u, sid, s(fd, "target"), s(fd, "basis"))} is required for this system.`;
  });
}

export async function fwPoamAction(fd: FormData) {
  moduleForm("frameworks");
  await handle(fd, (u) => {
    if (s(fd, "op") === "complete") {
      const r = completeFwPoams(u, fwFor(u, fd, EDITOR_ROLES, "complete POA&M items"));
      return `${r.done.length} POA&M item(s) completed${r.requested.length ? `; ${r.requested.length} sent to the ISSM or SCA to validate the closure` : ""}.`;
    }
    const made = raiseFwPoams(u, fwFor(u, fd, EDITOR_ROLES, "raise POA&M items"));
    return made ? `${made} POA&M item(s) raised.` : "Every NOT MET requirement already has a POA&M item.";
  });
}

/* ---------- Security directives (SI-5) ---------- */

function directiveInput(fd: FormData) {
  const day = (k: string) => s(fd, k) || null;
  return {
    number: s(fd, "number").slice(0, 100), kind: s(fd, "kind"), title: s(fd, "title").slice(0, 300), issuer: s(fd, "issuer").slice(0, 200),
    issued_on: day("issued_on"), ack_due: day("ack_due"), comply_due: day("comply_due"), report_due: day("report_due"),
    actions: s(fd, "actions").slice(0, 8000), reference: s(fd, "reference").slice(0, 500), controls: s(fd, "controls").slice(0, 300),
    pkg_query: s(fd, "pkg_query").slice(0, 500), pkg_versions: s(fd, "pkg_versions").slice(0, 500),
  };
}

export async function directiveAction(fd: FormData) {
  moduleForm("directives");
  await handle(fd, async (u) => {
    const op = s(fd, "op"), id = n(fd, "directive_id") || null;
    if (op === "import") {
      const f = fd.get("file");
      if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file, or a file passed on from the organization above's RAMP.");
      if (f.size > 10 * 1024 * 1024) throw new Error("The file is larger than 10 MB.");
      const data = Buffer.from(await f.arrayBuffer());
      if (isPassedOnFile(f.name, data)) {
        // From the organization above's RAMP: checked, then applied as a pull is (open ones always brought up to date).
        const r = importPassedOnFile(u, { name: f.name, data });
        return `From ${r.org}: ${r.added} directive(s) recorded, ${r.updated} updated${r.closed ? `, ${r.closed} closed by them (flagged; close each here when its work is done)` : ""}${r.skipped ? `, ${r.skipped} unchanged or closed here` : ""}${r.errors.length ? `. ${r.errors.length} row(s) skipped: ${r.errors.slice(0, 3).join(" ").replace(/\.$/, "")}` : ""}.${r.added ? " Add the systems each applies to." : ""}`;
      }
      if (/\.json$/i.test(f.name)) throw new Error("That JSON file isn't directives passed on from another RAMP.");
      const r = importDirectives(u, { name: f.name, data }, !!fd.get("update"));
      return `${r.added} directive(s) imported${r.updated ? `, ${r.updated} updated (${r.changes.slice(0, 3).map((c) => `${c.number}: ${c.fields.join(", ")}`).join("; ")}${r.changes.length > 3 ? "; …" : ""})` : ""}${r.skipped ? `, ${r.skipped} already recorded${fd.get("update") ? " and unchanged, or closed" : ""}` : ""}${r.errors.length ? `. ${r.errors.length} row(s) skipped: ${r.errors.slice(0, 3).join(" ").replace(/\.$/, "")}` : ""}.${r.added ? " Add the systems each applies to." : ""}`;
    }
    if (op === "save") {
      const nid = saveDirective(u, id, directiveInput(fd));
      return id ? "Directive saved." : `/directives/${nid}?ok=${encodeURIComponent("Directive recorded. Now add the systems it applies to.")}`;
    }
    if (!id) throw new Error("Directive not found.");
    if (op === "close" || op === "reopen") return `${closeDirective(u, id, op === "close", s(fd, "closed_note"))} ${op === "close" ? "closed" : "reopened"}.`;
    if (op === "report") { const on = s(fd, "reported_on"); return `${recordDirectiveReport(u, id, on, s(fd, "report_ref"))}: ${on ? "report to the issuer recorded" : "report cleared"}.`; }
    if (op === "delete") {
      if (fd.get("confirm") !== "on") throw new Error("Tick the box to confirm.");
      return `/directives?ok=${encodeURIComponent(`${deleteDirective(u, id)} deleted. POA&M items opened from it stay on their systems.`)}`;
    }
    if (op === "raise-poams") { const r = raiseProfilePoams(u, id); return `Raised ${r.made} POA&M item(s)${r.live ? `; ${r.live} shortfall(s) already have an open item` : ""}.`; }
    if (op === "assign") {
      const added = assignSystems(u, id, fd.get("all") === "1" ? assignableSystems(u, id) : fd.getAll("sys").map(Number));
      return added ? `${added} system(s) added.` : "Those systems were already on the directive.";
    }
    if (op === "respond-many") {
      const saved = saveResponses(u, id, fd.getAll("sys").map(Number), { status: s(fd, "status"), acknowledged_on: s(fd, "acknowledged_on") || null, completed_on: s(fd, "completed_on") || null,
        extension_to: s(fd, "extension_to") || null, notes: s(fd, "notes") });
      return `${saved} response(s) saved.`;
    }
    const sid = n(fd, "system_id");
    if (op === "unassign") { unassignSystem(u, id, sid); return "System removed from the directive."; }
    if (op === "respond") {
      saveResponse(u, id, sid, { status: s(fd, "status"), acknowledged_on: s(fd, "acknowledged_on") || null, completed_on: s(fd, "completed_on") || null,
        extension_to: s(fd, "extension_to") || null, notes: s(fd, "notes"), artifact_id: n(fd, "artifact_id") || null });
      return `/directives/${id}?ok=${encodeURIComponent("Response saved.")}#s${sid}`;
    }
    if (op === "poam") return `/systems/${sid}/poam/${responsePoam(u, id, sid)}`;
    throw new Error("Unknown action.");
  });
}

/* ---------- IA and IA-enabled products, NIAP evaluation (SA-4(7)) ---------- */

export async function iaProductAction(fd: FormData) {
  moduleForm("inventory");
  await handle(fd, async (u) => {
    const id = sysId(fd);
    if (s(fd, "op") === "remove") return `${removeIaProduct(u, id, n(fd, "component_id"))} removed from the IA product list.`;
    if (s(fd, "op") === "import") {
      const f = fd.get("file");
      if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
      if (f.size > 10 * 1024 * 1024) throw new Error("The file is larger than 10 MB.");
      const r = importIaProducts(u, id, { name: f.name, data: Buffer.from(await f.arrayBuffer()) });
      return `${r.added} product(s) added, ${r.updated} updated${r.errors.length ? `. ${r.errors.length} row(s) skipped: ${r.errors.slice(0, 3).join(" ").replace(/\.$/, "")}` : ""}.`;
    }
    const name = saveIaProduct(u, id, { component_id: n(fd, "component_id"), role: s(fd, "role"), technology: s(fd, "technology"), niap: s(fd, "niap"), pcl_id: s(fd, "pcl_id"), pp: s(fd, "pp"),
      maintenance_date: s(fd, "maintenance_date") || null, waiver: s(fd, "waiver"), waiver_expires: s(fd, "waiver_expires") || null, notes: s(fd, "notes") });
    return `/systems/${id}/inventory/niap?ok=${encodeURIComponent(`${name} saved.`)}`;
  });
}

/* ---------- personnel security (PS-3, PS-6) ---------- */

/** Save one person's personnel security record. Administrators only: eligibility and investigation details are PII. */
export async function savePersonnel(fd: FormData) {
  moduleForm("personnel");
  await handle(fd, async () => {
    const a = await requireAdmin();
    const uid = n(fd, "user_id");
    const who = get<{ username: string }>("SELECT username FROM users WHERE id = ?", uid);
    if (!who) throw new Error("User not found.");
    assertFresh(fd, get<{ updated_at: string }>("SELECT updated_at FROM personnel_security WHERE user_id = ?", uid)?.updated_at, "This personnel record");
    const today = new Date().toISOString().slice(0, 10);
    const date = (k: string, label: string) => {
      let v: string | null;
      try { v = isoDate(s(fd, k)); } catch { throw new Error(`${label}: enter a date.`); }
      if (v && v > today) throw new Error(`${label} is in the future.`);
      return v;
    };
    const pick = <T extends readonly string[]>(list: T, k: string, label: string) => {
      const raw = s(fd, k), v = oneOf(list, raw);
      if (raw && !v) throw new Error(`${label}: choose one of the listed values.`);
      return v;
    };
    const r = {
      eligibility: pick(ELIGIBILITY, "eligibility", "Eligibility"),
      investigation: pick(INVESTIGATIONS, "investigation", "Investigation"),
      investigated_on: date("investigated_on", "Investigation date"),
      cv_enrolled: fd.get("cv_enrolled") ? 1 : 0,
      interim: fd.get("interim") ? 1 : 0,
      nda_signed_on: date("nda_signed_on", "SF 312 date"),
      debriefed_on: date("debriefed_on", "Debriefing date"),
      verified_on: date("verified_on", "Verified on"),
      verified_in: s(fd, "verified_in").slice(0, 100),
      notes: s(fd, "notes").slice(0, 2000),
    };
    const cols = Object.keys(r) as (keyof typeof r)[];
    run(`INSERT INTO personnel_security(user_id, ${cols.join(", ")}, updated_by) VALUES (?, ${cols.map(() => "?").join(", ")}, ?)
      ON CONFLICT(user_id) DO UPDATE SET ${cols.map((k) => `${k} = excluded.${k}`).join(", ")}, updated_by = excluded.updated_by, updated_at = datetime('now')`,
      uid, ...cols.map((k) => r[k]), a.id);
    // The audit entry names what changed in outline only; dates and notes stay out of the log.
    audit(a, "Updated personnel security record", { entity: "user", id: who.username, details: { eligibility: r.eligibility, interim: !!r.interim, investigation: r.investigation, cv: !!r.cv_enrolled, sf312: !!r.nda_signed_on } });
    return withParam("/admin/personnel", "ok", `Record saved for ${who.username}.`);
  });
}

export async function deletePersonnel(fd: FormData) {
  moduleForm("personnel");
  await handle(fd, async () => {
    const a = await requireAdmin();
    const uid = n(fd, "user_id");
    const who = get<{ username: string }>("SELECT username FROM users WHERE id = ?", uid);
    if (!who || !run("DELETE FROM personnel_security WHERE user_id = ?", uid).changes) throw new Error("Record not found.");
    audit(a, "Deleted personnel security record", { entity: "user", id: who.username });
    return withParam("/admin/personnel", "ok", `Record deleted for ${who.username}.`);
  });
}

/* ---------- PKI certificates (SC-12, SC-17) ---------- */

/** Add the certificates in an uploaded PEM or DER file. Only the fields are kept; CA certificates in a chain are skipped. */
export async function importCertificates(fd: FormData) {
  moduleForm("pki");
  await handle(fd, async (u) => {
    const id = sysId(fd); editor(u, id, "edit the certificate list");
    const files = fd.getAll("file").filter((x): x is File => x instanceof File && x.size > 0);
    if (!files.length) throw new Error("Choose a certificate file.");
    if (files.length > 20) throw new Error("Upload at most 20 files at once.");
    const parsed: ReturnType<typeof parseCertFile> = [];
    for (const f of files) {
      if (f.size > 1024 * 1024) throw new Error(`${f.name} is larger than 1 MB.`);
      try { parsed.push(...parseCertFile(Buffer.from(await f.arrayBuffer()))); } catch (e) { throw new Error(`${f.name}: ${msg(e)}`); }
    }
    const f = { name: files.map((x) => x.name).join(", ") };
    // In a chain, keep the end-entity certificates and skip the CAs above them. A file of CA certificates only (a
    // self-signed certificate is often marked as a CA, or a CA certificate the system relies on) is kept whole.
    const ends = parsed.filter((p) => !p.ca);
    const leaves = ends.length ? ends : parsed, cas = parsed.length - leaves.length;
    const use = oneOf(CERT_USES, s(fd, "use")) || "TLS server";
    const comp = n(fd, "component_id") || null;
    if (comp && !get("SELECT 1 AS x FROM components WHERE id = ? AND system_id = ?", comp, id)) throw new Error("Component not found.");
    const owner = n(fd, "owner_id") || null;
    if (owner) checkOwner(id, owner);
    let added = 0, known = 0, refilled = 0;
    const renewals: string[] = [], names: string[] = [];
    const chains = chainChecks(parsed, leaves);
    // OCSP needs the network, so it's asked before the transaction.
    const ocsp = new Map<string, Awaited<ReturnType<typeof inventoryOcsp>>>();
    for (const p of leaves) ocsp.set(p.sha256, await inventoryOcsp(p.x, chains.get(p.sha256)?.issuer));
    const chainNotes: string[] = [];
    tx(() => {
      for (const p of leaves) {
        const older = p.subject ? all<{ name: string; not_after: string | null }>("SELECT name, not_after FROM certificates WHERE system_id = ? AND status = 'In use' AND subject = ? AND sha256 <> ? AND (not_after IS NULL OR not_after < ?)", id, p.subject, p.sha256, p.not_after ?? "9999") : [];
        for (const o of older) renewals.push(`${o.name}${o.not_after ? ` (expires ${o.not_after})` : ""}`);
        const ch = chains.get(p.sha256);
        const pem = [p.x, ...parsed.filter((q) => q.ca && q.sha256 !== p.sha256).map((q) => q.x)].map((x) => x.toString()).join("");
        const have = get<{ id: number; pem: string }>("SELECT id, pem FROM certificates WHERE system_id = ? AND sha256 = ?", id, p.sha256);
        if (have) {
          // Listed before certificates were kept: keep this copy now, so its chain is checked again from here on.
          if (!have.pem) { run("UPDATE certificates SET pem = ?, chain_status = ?, chain_detail = ?, chain_checked = datetime('now') WHERE id = ?", pem, ch?.status ?? "", (ch?.detail ?? "").slice(0, 1000), have.id); refilled++; }
          const o = ocsp.get(p.sha256);
          if (o) run("UPDATE certificates SET ocsp_status = ?, ocsp_detail = ?, ocsp_checked = datetime('now') WHERE id = ?", o.status, o.detail.slice(0, 1000), have.id);
          else known++;
          continue;
        }
        run(`INSERT INTO certificates(system_id, name, use, subject, issuer, issuer_type, serial, not_before, not_after, key_alg, key_size, curve, sans, sha256, source, created_by, component_id, owner_id, chain_status, chain_detail, chain_checked, pem, ocsp_status, ocsp_detail, ocsp_checked)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'Uploaded', ?, ?, ?, ?, ?, datetime('now'), ?, ?, ?, CASE WHEN ? = '' THEN NULL ELSE datetime('now') END)`, id, (p.cn || p.subject || "Certificate").slice(0, 300), use, p.subject, p.issuer, p.issuer_type, p.serial,
          p.not_before, p.not_after, p.key_alg, p.key_size, p.curve, p.sans, p.sha256, u.id, comp, owner, ch?.status ?? "", (ch?.detail ?? "").slice(0, 1000), pem,
          ocsp.get(p.sha256)?.status ?? "", (ocsp.get(p.sha256)?.detail ?? "").slice(0, 1000), ocsp.get(p.sha256)?.status ?? "");
        if (ocsp.get(p.sha256)?.status === "Revoked") chainNotes.push(`${p.cn || "a certificate"}: revoked (OCSP)`);
        if (ch && (ch.status === "Revoked" || ch.status === "Signature invalid")) chainNotes.push(`${p.cn || "a certificate"}: ${ch.status.toLowerCase()}`);
        added++; names.push(p.cn || p.subject || "Certificate");
      }
    });
    audit(u, "Imported certificates", { system: id, entity: "certificate", details: { file: f.name.slice(0, 200), added, known, refilled, ca_skipped: cas, component_id: comp, owner_id: owner } });
    if (added) notifyNewOwner(u, owner, null, id, added === 1 ? `the certificate ${names[0]}` : `${added} certificates`, `/systems/${id}/crypto/certificates`);
    const parts = [`${added} certificate${added === 1 ? "" : "s"} added${names.length ? ` (${names.slice(0, 5).join(", ")}${names.length > 5 ? ", …" : ""})` : ""}`];
    if (known) parts.push(`${known} already listed`);
    if (refilled) parts.push(`${refilled} already listed, now kept so ${refilled === 1 ? "its chain is" : "their chains are"} checked again when CRLs change`);
    if (cas) parts.push(`${cas} CA certificate${cas === 1 ? "" : "s"} in the chain skipped`);
    if (chainNotes.length) parts.push(`check: ${chainNotes.join("; ")}`);
    const renew = renewals.length ? ` Same subject as ${[...new Set(renewals)].join(", ")}: retire the older certificate once the new one is in place.` : "";
    return `${parts.join("; ")}.${renew}`;
  });
}

/** Check every kept certificate's chain and revocation again now. */
export async function recheckCertificateChains(fd: FormData) {
  moduleForm("pki");
  await handle(fd, async (u) => {
    const id = sysId(fd); editor(u, id, "recheck certificate chains");
    const r = await recheckChainsNow(id, u);
    audit(u, "Rechecked certificate chains", { system: id, entity: "certificate", details: r });
    return `${r.checked} certificate${r.checked === 1 ? "" : "s"} checked; ${r.changed} changed; ${r.ocspAsked} asked by OCSP${r.revoked.length ? `; newly revoked: ${r.revoked.join(", ")}` : ""}.`;
  });
}

export async function saveCertificate(fd: FormData) {
  moduleForm("pki");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the certificate list");
    const cid = n(fd, "certificate_id");
    const was = cid ? certificate(id, cid) : undefined;
    if (cid && !was) throw new Error("Certificate not found.");
    if (was) assertFresh(fd, (was as { updated_at?: string | null }).updated_at, "This certificate");
    const name = s(fd, "name").slice(0, 300);
    if (!name) throw new Error("Say where the certificate is used.");
    const pick = <T extends readonly string[]>(list: T, k: string, label: string, dflt: T[number] | "") => {
      const raw = s(fd, k); if (!raw) return dflt;
      const v = oneOf(list, raw); if (!v) throw new Error(`${label}: choose one of the listed values.`); return v;
    };
    const comp = n(fd, "component_id") || null;
    if (comp && !get("SELECT 1 AS x FROM components WHERE id = ? AND system_id = ?", comp, id)) throw new Error("Component not found.");
    // The owner holds a role on the system, so the reminder reaches them.
    const owner = n(fd, "owner_id") || null;
    if (owner && owner !== was?.owner_id) checkOwner(id, owner);
    const common = { name, use: pick(CERT_USES, "use", "Use", "TLS server"), status: pick(CERTIFICATE_STATUSES, "status", "Status", "In use"),
      issuer_type: pick(ISSUER_TYPES, "issuer_type", "Issuer", ""), component_id: comp, owner_id: owner, notes: s(fd, "notes").slice(0, 4000) };
    // Fields read from an uploaded file stay as read; entered certificates take them from the form.
    const date = (k: string, label: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error(`${label}: enter a date.`); } };
    const entered: Record<string, string | number | null> = was?.source === "Uploaded" ? {} : {
      subject: s(fd, "subject").slice(0, 1000), issuer: s(fd, "issuer").slice(0, 1000), serial: s(fd, "serial").slice(0, 200),
      not_before: date("not_before", "Valid from"), not_after: date("not_after", "Expires"),
      key_alg: (["rsa", "ec", "ed25519", "dsa"].includes(s(fd, "key_alg")) ? s(fd, "key_alg") : ""), key_size: n(fd, "key_size") || null,
      curve: s(fd, "curve").slice(0, 50), sans: s(fd, "sans").slice(0, 2000),
    };
    if ("not_after" in entered && !entered.not_after) throw new Error("Enter the expiry date.");
    if (entered.not_before && entered.not_after && String(entered.not_before) > String(entered.not_after)) throw new Error("The valid-from date is after the expiry date.");
    if (!common.issuer_type && entered.subject && entered.issuer) common.issuer_type = guessIssuerType(String(entered.subject), String(entered.issuer)) as typeof common.issuer_type;
    const r: Record<string, string | number | null> = { ...common, ...entered };
    const cols = Object.keys(r);
    if (was) {
      run(`UPDATE certificates SET ${cols.map((k) => `${k} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...cols.map((k) => r[k]), cid);
      audit(u, "Updated certificate", { system: id, entity: "certificate", id: cid, details: { name, status: common.status, owner: owner } });
      notifyNewOwner(u, owner, was.owner_id, id, `certificate ${name}`, `/systems/${id}/crypto/certificates?edit=${cid}#cert-form`);
      return withParam(`/systems/${id}/crypto/certificates`, "ok", "Certificate saved.");
    }
    const nid = Number(run(`INSERT INTO certificates(system_id, ${cols.join(", ")}, source, created_by) VALUES (?, ${cols.map(() => "?").join(", ")}, 'Entered', ?)`, id, ...cols.map((k) => r[k]), u.id).lastInsertRowid);
    audit(u, "Added certificate", { system: id, entity: "certificate", id: nid, details: { name, owner } });
    notifyNewOwner(u, owner, null, id, `certificate ${name}`, `/systems/${id}/crypto/certificates?edit=${nid}#cert-form`);
    return "Certificate added.";
  });
}

export async function deleteCertificate(fd: FormData) {
  moduleForm("pki");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the certificate list");
    const cid = n(fd, "certificate_id");
    const was = certificate(id, cid);
    if (!was || !run("DELETE FROM certificates WHERE id = ? AND system_id = ?", cid, id).changes) throw new Error("Certificate not found.");
    audit(u, "Deleted certificate", { system: id, entity: "certificate", id: cid, details: { name: was.name } });
    return withParam(`/systems/${id}/crypto/certificates`, "ok", "Certificate deleted.");
  });
}

/* ---------- facilities (PE-2, PE-3, PE-18) ---------- */

export async function saveFacility(fd: FormData) {
  moduleForm("facilities");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the facility list");
    const fid = n(fd, "facility_id");
    const wasFac = fid ? facilityRow(id, fid) : undefined;
    if (fid && !wasFac) throw new Error("Facility not found.");
    if (wasFac) assertFresh(fd, (wasFac as { updated_at?: string | null }).updated_at, "This facility");
    const name = s(fd, "name").slice(0, 300);
    if (!name) throw new Error("Name the facility or room.");
    const pick = <T extends readonly string[]>(list: T, k: string, label: string, dflt: T[number] | "") => {
      const raw = s(fd, k); if (!raw) return dflt;
      const v = oneOf(list, raw); if (!v) throw new Error(`${label}: choose one of the listed values.`); return v;
    };
    const date = (k: string, label: string) => { try { return isoDate(s(fd, k)); } catch { throw new Error(`${label}: enter a date.`); } };
    const r: Record<string, string | null> = {
      name, location: s(fd, "location").slice(0, 300), kind: pick(FACILITY_KINDS, "kind", "Kind", ""), status: pick(FACILITY_STATUSES, "status", "Status", "In use"),
      approved_level: pick(APPROVED_LEVELS, "approved_level", "Approved for", ""), approval_ref: s(fd, "approval_ref").slice(0, 200), approved_by: s(fd, "approved_by").slice(0, 200),
      approved_on: date("approved_on", "Approved on"), review_due: date("review_due", "Review due"), notes: s(fd, "notes").slice(0, 4000),
    };
    if (r.approved_on && r.approved_on > new Date().toISOString().slice(0, 10)) throw new Error("The approval date is in the future.");
    if (r.approved_on && r.review_due && r.review_due < r.approved_on) throw new Error("The review date is before the approval date.");
    const owner = n(fd, "owner_id") || null;
    if (owner && owner !== wasFac?.owner_id) checkOwner(id, owner);
    (r as Record<string, string | number | null>).owner_id = owner;
    const art = n(fd, "artifact_id") || null;
    if (art && !get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", art, id)) throw new Error("Approval document not found on this system.");
    (r as Record<string, string | number | null>).artifact_id = art;
    const cols = Object.keys(r);
    if (fid) {
      run(`UPDATE facilities SET ${cols.map((k) => `${k} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...cols.map((k) => r[k]), fid);
      audit(u, "Updated facility", { system: id, entity: "facility", id: fid, details: { name, kind: r.kind, approved_level: r.approved_level, status: r.status, owner } });
      notifyNewOwner(u, owner, wasFac?.owner_id, id, `facility ${name}`, `/systems/${id}/inventory/facilities?edit=${fid}#facility-form`);
      return withParam(`/systems/${id}/inventory/facilities`, "ok", "Facility saved.");
    }
    const nid = Number(run(`INSERT INTO facilities(system_id, ${cols.join(", ")}, created_by) VALUES (?, ${cols.map(() => "?").join(", ")}, ?)`, id, ...cols.map((k) => r[k]), u.id).lastInsertRowid);
    audit(u, "Added facility", { system: id, entity: "facility", id: nid, details: { name, kind: r.kind, approved_level: r.approved_level, owner } });
    notifyNewOwner(u, owner, null, id, `facility ${name}`, `/systems/${id}/inventory/facilities?edit=${nid}#facility-form`);
    return "Facility added.";
  });
}

export async function deleteFacility(fd: FormData) {
  moduleForm("facilities");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the facility list");
    const fid = n(fd, "facility_id");
    const was = facilityRow(id, fid);
    if (!was || !run("DELETE FROM facilities WHERE id = ? AND system_id = ?", fid, id).changes) throw new Error("Facility not found.");
    audit(u, "Deleted facility", { system: id, entity: "facility", id: fid, details: { name: was.name } });
    return withParam(`/systems/${id}/inventory/facilities`, "ok", "Facility deleted.");
  });
}

/** Import personnel security records from a spreadsheet (administrators only); all rows or none. */
export async function importPersonnelAction(fd: FormData) {
  moduleForm("personnel");
  await handle(fd, async () => {
    const a = await requireAdmin();
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose the spreadsheet (.csv or .xlsx).");
    if (f.size > 10 * 1024 * 1024) throw new Error("File is larger than 10 MB.");
    const { rows } = readTable(f.name, Buffer.from(await f.arrayBuffer()), (row) => row.some((c) => /^(user ?name|login|account|e-?mail)$/i.test((c ?? "").trim())));
    return withParam("/admin/personnel", "ok", importPersonnel(a, rows, !!fd.get("check_only")));
  });
}

/**
 * Remove every role a disabled account holds, on systems and on organization units, in one step (PS-4). Administrators
 * only, and only for a disabled account. Each removal is audited; appointments for roles no longer held end with them.
 */
export async function removeAllRolesAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const uid = n(fd, "user_id");
    const who = get<{ username: string; active: number }>("SELECT username, active FROM users WHERE id = ?", uid);
    if (!who) throw new Error("User not found.");
    if (who.active) throw new Error("Disable the account first; this removes the roles of disabled accounts only.");
    const held = all<{ system_id: number; role: string }>("SELECT DISTINCT system_id, role FROM effective_roles WHERE user_id = ?", uid);
    const direct = all<{ system_id: number; role: string }>("SELECT system_id, role FROM system_roles WHERE user_id = ?", uid);
    const units = all<{ org_unit_id: number; role: string; name: string }>("SELECT r.org_unit_id, r.role, o.name FROM org_roles r JOIN org_units o ON o.id = r.org_unit_id WHERE r.user_id = ?", uid);
    const ownedCerts = all<{ id: number; system_id: number; name: string }>("SELECT id, system_id, name FROM certificates WHERE owner_id = ?", uid);
    const ownedFacs = all<{ id: number; system_id: number; name: string }>("SELECT id, system_id, name FROM facilities WHERE owner_id = ?", uid);
    if (!direct.length && !units.length && !ownedCerts.length && !ownedFacs.length) throw new Error(`${who.username} holds no roles.`);
    tx(() => {
      run("DELETE FROM system_roles WHERE user_id = ?", uid);
      run("DELETE FROM org_roles WHERE user_id = ?", uid);
      // An owner must hold a role on the system, so ownership goes with the roles; the leads get the reminders again.
      run("UPDATE certificates SET owner_id = NULL WHERE owner_id = ?", uid);
      run("UPDATE facilities SET owner_id = NULL WHERE owner_id = ?", uid);
      for (const c of ownedCerts) audit(a, "Cleared certificate owner", { system: c.system_id, entity: "certificate", id: c.id, details: { name: c.name, reason: "disabled account (PS-4)" } });
      for (const f of ownedFacs) audit(a, "Cleared facility owner", { system: f.system_id, entity: "facility", id: f.id, details: { name: f.name, reason: "disabled account (PS-4)" } });
      for (const r of direct) audit(a, "Removed role", { system: r.system_id, details: { user_id: uid, role: r.role, reason: "disabled account (PS-4)" } });
      for (const r of units) audit(a, "Removed organization role", { entity: "user", id: who.username, details: { unit: r.name, role: r.role, reason: "disabled account (PS-4)" } });
      for (const h of held) removeAppointment(a, h.system_id, uid, h.role);
    });
    const parts = [direct.length && `${direct.length} system role${direct.length === 1 ? "" : "s"}`, units.length && `${units.length} unit role${units.length === 1 ? "" : "s"}`,
      ownedCerts.length + ownedFacs.length && `ownership of ${ownedCerts.length + ownedFacs.length} certificate(s) and facilit(ies)`].filter(Boolean).join(", ");
    const still = (get<{ n: number }>("SELECT (SELECT COUNT(*) FROM poam_items WHERE owner_id = ? AND status IN ('Open','Ongoing')) + (SELECT COUNT(*) FROM system_controls WHERE owner_id = ?) + (SELECT COUNT(*) FROM ato_conditions WHERE owner_id = ? AND status = 'Open') AS n", uid, uid, uid)?.n ?? 0);
    return withParam("/admin/personnel#disabled", "ok", `Removed ${parts} from ${who.username}.${still ? ` ${still} open POA&M item(s), control(s) or condition(s) still name them as owner; use Reassign to move them.` : ""}`);
  });
}

/** Add to this system a copy of a facility another system lists (the same building or SCIF), including its approval. */
export async function copyFacility(fd: FormData) {
  moduleForm("facilities");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the facility list");
    const src = get<{ id: number; system_id: number; system: string } & Record<string, string | null>>("SELECT f.*, s.name AS system FROM facilities f JOIN systems s ON s.id = f.system_id WHERE f.id = ?", n(fd, "source_id"));
    if (!src || src.system_id === id || !canView(u, src.system_id)) throw new Error("Facility not found.");
    if (get("SELECT 1 AS x FROM facilities WHERE system_id = ? AND name = ? COLLATE NOCASE", id, src.name)) throw new Error(`This system already lists ${src.name}.`);
    const cols = ["name", "location", "kind", "approved_level", "approval_ref", "approved_by", "approved_on", "review_due"];
    const nid = Number(run(`INSERT INTO facilities(system_id, ${cols.join(", ")}, status, notes, created_by) VALUES (?, ${cols.map(() => "?").join(", ")}, 'In use', ?, ?)`,
      id, ...cols.map((k) => src[k]), `Copied from ${src.system}.${src.notes ? " " + src.notes : ""}`.slice(0, 4000), u.id).lastInsertRowid);
    audit(u, "Copied facility", { system: id, entity: "facility", id: nid, details: { name: src.name, from_system: src.system_id } });
    return withParam(`/systems/${id}/inventory/facilities`, "ok", `Added ${src.name}, copied from ${src.system}.`);
  });
}

/** Retire a certificate in one click (it stays listed, unchecked). */
export async function retireCertificate(fd: FormData) {
  moduleForm("pki");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the certificate list");
    const cid = n(fd, "certificate_id"), was = certificate(id, cid);
    if (!was) throw new Error("Certificate not found.");
    run("UPDATE certificates SET status = 'Retired', updated_at = datetime('now') WHERE id = ? AND system_id = ?", cid, id);
    audit(u, "Retired certificate", { system: id, entity: "certificate", id: cid, details: { name: was.name } });
    return withParam(`/systems/${id}/crypto/certificates`, "ok", `Retired ${was.name}.`);
  });
}

/** Retire a facility in one click (it stays listed, unchecked). */
export async function retireFacility(fd: FormData) {
  moduleForm("facilities");
  await handle(fd, (u) => {
    const id = sysId(fd); editor(u, id, "edit the facility list");
    const fid = n(fd, "facility_id"), was = facilityRow(id, fid);
    if (!was) throw new Error("Facility not found.");
    run("UPDATE facilities SET status = 'Retired', updated_at = datetime('now') WHERE id = ? AND system_id = ?", fid, id);
    audit(u, "Retired facility", { system: id, entity: "facility", id: fid, details: { name: was.name } });
    return withParam(`/systems/${id}/inventory/facilities`, "ok", `Retired ${was.name}.`);
  });
}

/** Move what a disabled account owns to another person (PS-4). Administrators only. */
export async function reassignOwnedAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const r = reassignOwned(a, n(fd, "user_id"), n(fd, "to_id"));
    if (!r.moved && !r.kept) throw new Error("Nothing to reassign.");
    return withParam("/admin/personnel#disabled", "ok", `Reassigned ${r.moved} item(s) to ${r.to}.${r.kept ? ` ${r.kept} item(s) stayed: ${r.to} can't take them on those systems (owning work needs a role other than read-only; answering evidence requests needs SO, ISSM, ISSO, CCP or PO; leading an assessment needs SCA).` : ""}`);
  });
}

/** Email a person newly made the owner of a certificate or facility, unless they made the change themselves. */
function notifyNewOwner(u: User, ownerId: number | null, before: number | null | undefined, systemId: number, what: string, path: string) {
  if (!ownerId || ownerId === before || ownerId === u.id) return;
  const sys = get<{ name: string; acronym: string | null }>("SELECT name, acronym FROM systems WHERE id = ?", systemId);
  notifyUsers([ownerId], `You now own ${what} on ${sys?.acronym || sys?.name}`, `${u.display_name} made you the owner of ${what} on ${sys?.name}.`, path);
}

/** Import certificates from a spreadsheet (all rows or none); ones already listed, by fingerprint or by name and subject, are skipped. */
export async function importCertificateSheet(fd: FormData) {
  moduleForm("pki");
  await handle(fd, async (u) => {
    const id = sysId(fd); editor(u, id, "edit the certificate list");
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
    if (f.size > 10 * 1024 * 1024) throw new Error("The file is larger than 10 MB.");
    const { rows } = readTable(f.name, Buffer.from(await f.arrayBuffer()), (row) => row.some((c) => /^(where used|name|certificate)$/i.test((c ?? "").trim())));
    const { entries, errors } = parseCertRows(rows);
    // Owner by username or name among people who can own work here; component by name.
    const ownerOf = ownerResolver(id);
    const comps = all<{ id: number; name: string }>("SELECT id, name FROM components WHERE system_id = ?", id);
    const resolved = entries.map((e) => {
      const o = e.owner_text ? ownerOf(e.owner_text) : { hit: undefined, count: 0 };
      if (e.owner_text) ownerProblem(errors, e.line, e.owner_text, o.count);
      const c = named(comps, (x) => x.name, e.component_text ?? "");
      if (e.component_text && c.count !== 1) errors.push(c.count ? `Row ${e.line}: ${c.count} components on this system are named "${e.component_text}"; give them distinct names first.` : `Row ${e.line}: no component named "${e.component_text}" on this system.`);
      return { ...e, owner_id: o.hit?.id ?? null, component_id: c.hit?.id ?? null };
    });
    if (errors.length) throw new Error(`Nothing was imported. ${errors.length} problem(s): ${errors.slice(0, 8).join(" ")}${errors.length > 8 ? " …" : ""}`);
    let added = 0, known = 0;
    tx(() => { for (const e of resolved) {
      if ((e.sha256 && get("SELECT 1 AS x FROM certificates WHERE system_id = ? AND sha256 = ?", id, e.sha256)) || get("SELECT 1 AS x FROM certificates WHERE system_id = ? AND name = ? AND subject = ?", id, e.name, e.subject)) { known++; continue; }
      const cols = ["name", "use", "status", "subject", "issuer", "issuer_type", "serial", "not_before", "not_after", "key_alg", "key_size", "curve", "sans", "sha256", "notes", "owner_id", "component_id"] as const;
      run(`INSERT INTO certificates(system_id, ${cols.join(", ")}, source, created_by) VALUES (?, ${cols.map(() => "?").join(", ")}, 'Entered', ?)`, id, ...cols.map((k) => e[k] ?? null), u.id);
      added++;
    } });
    audit(u, "Imported certificate list", { system: id, entity: "certificate", details: { file: f.name.slice(0, 200), added, known } });
    return `${added} certificate(s) added${known ? `; ${known} already listed` : ""}.`;
  });
}

/** Import facilities from a spreadsheet (all rows or none); names already listed are skipped. */
export async function importFacilitySheet(fd: FormData) {
  moduleForm("facilities");
  await handle(fd, async (u) => {
    const id = sysId(fd); editor(u, id, "edit the facility list");
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
    if (f.size > 10 * 1024 * 1024) throw new Error("The file is larger than 10 MB.");
    const { rows } = readTable(f.name, Buffer.from(await f.arrayBuffer()), (row) => row.some((c) => /^(facility|name|area|room)$/i.test((c ?? "").trim())));
    const { entries, errors } = parseFacilityRows(rows, new Date().toISOString().slice(0, 10));
    // Owner by username or name among people who can own work here; the approval document by its title on this system.
    const ownerOf = ownerResolver(id);
    const docs = all<{ id: number; title: string }>("SELECT id, title FROM artifacts WHERE system_id = ? AND superseded_at IS NULL", id);
    const resolved = entries.map((e) => {
      const o = e.owner_text ? ownerOf(e.owner_text) : { hit: undefined, count: 0 };
      if (e.owner_text) ownerProblem(errors, e.line, e.owner_text, o.count);
      const d = named(docs, (x) => x.title, e.document_text ?? "");
      if (e.document_text && d.count !== 1) errors.push(d.count ? `Row ${e.line}: ${d.count} current artifacts on this system are titled "${e.document_text}"; give their file or ID in the notes and link it by hand.` : `Row ${e.line}: no current artifact titled "${e.document_text}" on this system.`);
      return { ...e, owner_id: o.hit?.id ?? null, artifact_id: d.hit?.id ?? null };
    });
    if (errors.length) throw new Error(`Nothing was imported. ${errors.length} problem(s): ${errors.slice(0, 8).join(" ")}${errors.length > 8 ? " …" : ""}`);
    let added = 0, known = 0;
    tx(() => { for (const e of resolved) {
      if (get("SELECT 1 AS x FROM facilities WHERE system_id = ? AND name = ? COLLATE NOCASE", id, e.name)) { known++; continue; }
      const cols = ["name", "location", "kind", "status", "approved_level", "approval_ref", "approved_by", "approved_on", "review_due", "notes", "owner_id", "artifact_id"] as const;
      run(`INSERT INTO facilities(system_id, ${cols.join(", ")}, created_by) VALUES (?, ${cols.map(() => "?").join(", ")}, ?)`, id, ...cols.map((k) => e[k] ?? null), u.id);
      added++;
    } });
    audit(u, "Imported facility list", { system: id, entity: "facility", details: { file: f.name.slice(0, 200), added, known } });
    return `${added} facilit${added === 1 ? "y" : "ies"} added${known ? `; ${known} already listed` : ""}.`;
  });
}

/** Find a person who can own work on the system by username or display name (case ignored), for spreadsheet imports. */
function ownerProblem(errors: string[], line: number, text: string, count: number) {
  if (count > 1) errors.push(`Row ${line}: ${count} people who can own work on this system are named "${text}"; give the username.`);
  else if (!count) errors.push(`Row ${line}: owner "${text}" can't own work on this system.`);
}

function ownerResolver(systemId: number) {
  const people = all<{ id: number; username: string; display_name: string }>(
    "SELECT u.id, u.username, u.display_name FROM users u WHERE u.id IN (" + assignable(systemId).map((p) => p.id).join(",") + (assignable(systemId).length ? "" : "0") + ")");
  return (text: string) => personNamed(people, text);
}

/* ---------- framework profiles and the shared control library ---------- */

export async function profileAction(fd: FormData) {
  moduleForm("profiles");
  await handle(fd, async (u) => {
    const op = s(fd, "op"), id = n(fd, "profile_id");
    if (op === "import") {
      const f = fd.get("file");
      if (!(f instanceof File) || !f.size) throw new Error("Choose the profile file (CSV, Excel or OSCAL catalog JSON).");
      if (f.size > 20 * 1024 * 1024) throw new Error("The file is larger than 20 MB.");
      const r = importProfile(u, { family: s(fd, "family"), title: s(fd, "title"), publisher: s(fd, "publisher"), issuer: s(fd, "issuer"), edition: s(fd, "edition"), kind: s(fd, "kind"), content: s(fd, "content"),
        source: s(fd, "source"), license_note: s(fd, "license_note"), effective_from: s(fd, "effective_from"), effective_to: s(fd, "effective_to"), bench_product: s(fd, "bench_product"), bench_version: s(fd, "bench_version"), bench_profile: s(fd, "bench_profile") }, { name: path.basename(f.name), data: Buffer.from(await f.arrayBuffer()) });
      const carried = suggestionsFor(r.id).filter((x) => x.source === "Earlier edition").length;
      return withParam(`/frameworks/profiles/${r.id}`, "ok", `Imported ${r.count} requirement(s). Nothing is mapped yet: map them to library controls, and have each mapping reviewed.${carried ? ` ${carried} accepted mapping(s) from an earlier edition can be carried over from Mapping suggestions, each reviewed again.` : ""}`);
    }
    if (op === "load-bundled") { const r = loadBundledProfile(u, s(fd, "family"), s(fd, "edition")); return withParam(`/frameworks/profiles/${r.id}`, "ok", `Loaded the bundled copy: ${r.count} rows. Nothing is mapped yet: map them to library controls, and have each mapping reviewed.`); }
    if (op === "review-rule") { setProfileReviewRule(u, n(fd, "system_id") || null, s(fd, "rule"), n(fd, "unit_id") || null); return "Review rule saved. It applies to assessments completed from now on."; }
    if (op === "applicability") { const scope = s(fd, "scope"); setApplicability(u, { family: s(fd, "family"), system_id: /^\d+$/.test(scope) ? Number(scope) : null, unit_id: /^u:\d+$/.test(scope) ? Number(scope.slice(2)) : null, decision: s(fd, "decision"), rationale: String(fd.get("rationale") ?? ""), source: s(fd, "source"), review_by: s(fd, "review_by"), reassess_months: s(fd, "reassess_months") }); return "Decision recorded."; }
    if (op === "status") { setProfileStatus(u, id, s(fd, "status")); return "Status saved."; }
    if (op === "reviewed") { setProfileReviewed(u, id, s(fd, "last_reviewed")); return s(fd, "last_reviewed") ? "Review date saved." : "Review date cleared."; }
    if (op === "delete") { deleteProfile(u, id); return withParam("/frameworks/profiles", "ok", "Profile deleted."); }
    throw new Error("Unknown action.");
  });
}

export async function libControlAction(fd: FormData) {
  moduleForm("profiles");
  await handle(fd, async (u) => {
    const op = s(fd, "op"), cid = n(fd, "control_id") || null;
    if (op === "save") {
      const nid = saveLibControl(u, cid, { ref: s(fd, "ref"), title: s(fd, "title"), statement: String(fd.get("statement") ?? ""), owner_id: n(fd, "owner_id") || null, status: s(fd, "status") });
      return cid ? "Control saved." : withParam(`/control-library/${nid}`, "ok", "Control created. Map it to profile requirements below.");
    }
    if (op === "map") { addMapping(u, { control_id: cid!, profile_id: n(fd, "profile_id"), req_ref: s(fd, "req_ref"), relation: s(fd, "relation"), rationale: String(fd.get("rationale") ?? ""), limitations: String(fd.get("limitations") ?? ""), confidence: s(fd, "confidence") }); return "Mapping proposed. It counts once someone else accepts it."; }
    if (op === "review") { reviewMapping(u, n(fd, "mapping_id"), s(fd, "review"), String(fd.get("note") ?? "")); return "Review recorded."; }
    if (op === "unmap") { deleteMapping(u, n(fd, "mapping_id")); return "Mapping deleted."; }
    if (op === "import-controls" || op === "import-mappings") {
      const f = fd.get("file");
      if (!(f instanceof File) || !f.size) throw new Error("Choose a CSV or Excel file.");
      if (f.size > 20 * 1024 * 1024) throw new Error("The file is larger than 20 MB.");
      const file = { name: path.basename(f.name), data: Buffer.from(await f.arrayBuffer()) }, check = fd.get("check_only") === "on";
      return op === "import-controls" ? importLibControls(u, file, check) : importLibMappings(u, file, check);
    }
    if (op === "link-finding") { linkFinding(u, cid!, n(fd, "finding_id"), String(fd.get("note") ?? "")); return "Finding linked. Its status stays live here; it is context for assessors, not a result."; }
    if (op === "unlink-finding") { unlinkFinding(u, n(fd, "link_id")); return "Link removed. The finding itself is unchanged."; }
    if (op === "propose-suggested") return proposeSuggested(u, n(fd, "profile_id"), fd.getAll("pick").map(String), { relation: s(fd, "relation"), note: String(fd.get("note") ?? "") });
    if (op === "dismiss-suggested") return dismissSuggested(u, n(fd, "profile_id"), fd.getAll("pick").map(String), String(fd.get("note") ?? ""));
    if (op === "restore-suggested") { restoreDismissed(u, n(fd, "dismissed_id")); return "Suggestion offered again if it still qualifies."; }
    if (op === "bulk-review") return bulkReviewMappings(u, fd.getAll("ids").map(Number).filter(Boolean), s(fd, "review"), String(fd.get("note") ?? ""));
    throw new Error("Unknown action.");
  });
}

export async function crosswalkAction(fd: FormData) {
  moduleForm("profiles");
  await handle(fd, async (u) => {
    const op = s(fd, "op");
    if (op === "delete") { deleteCrosswalk(u, n(fd, "crosswalk_id")); return "Crosswalk removed. Mappings and results are unchanged."; }
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose the crosswalk file (.csv or .xlsx).");
    if (f.size > 10 * 1024 * 1024) throw new Error("The file is larger than 10 MB.");
    return importCrosswalk(u, { title: s(fd, "title"), from_profile_id: n(fd, "from_profile_id"), to_profile_id: n(fd, "to_profile_id"), source: s(fd, "source"), license_note: s(fd, "license_note") },
      { name: f.name, data: Buffer.from(await f.arrayBuffer()) }, !!fd.get("check_only"));
  });
}

export async function profileAssessmentAction(fd: FormData) {
  moduleForm("profiles");
  await handle(fd, async (u) => {
    const op = s(fd, "op"), id = n(fd, "assessment_id");
    if (op === "create") {
      const r = createProfileAssessment(u, { profile_id: n(fd, "profile_id"), system_id: n(fd, "system_id") || null, name: s(fd, "name"), type: s(fd, "type"), as_of: s(fd, "as_of"),
        period_start: s(fd, "period_start"), period_end: s(fd, "period_end"), assessor: s(fd, "assessor"), formal_ref: s(fd, "formal_ref"), carry_from: n(fd, "carry_from") || null });
      const c = r.carried;
      return withParam(`/frameworks/profiles/assessments/${r.id}`, "ok", c ? `Assessment started from the earlier one: ${c.carried.length} requirement(s) show their earlier result as a reference only and start Not assessed; ${c.added.length} are new in this edition${c.dropped.length ? `; ${c.dropped.length} earlier requirement(s) are not in it (${c.dropped.slice(0, 5).join(", ")}${c.dropped.length > 5 ? ", …" : ""})` : ""}.` : "Assessment started. Every requirement starts Not assessed.");
    }
    if (op === "result") { saveProfileResult(u, id, s(fd, "req_ref"), { result: s(fd, "result"), implementation: s(fd, "implementation"), evidence: s(fd, "evidence"), evidence_ref: s(fd, "evidence_ref"), evidence_on: s(fd, "evidence_on"), artifact_id: n(fd, "artifact_id") || null, remediation: s(fd, "remediation"), justification: String(fd.get("justification") ?? ""), note: String(fd.get("note") ?? "") }); return `Saved ${s(fd, "req_ref")}.`; }
    if (op === "create-many") {
      const r = createProfileForSystems(u, { profile_id: n(fd, "profile_id"), name: s(fd, "name"), type: s(fd, "type"), as_of: s(fd, "as_of"), period_start: s(fd, "period_start"), period_end: s(fd, "period_end"), assessor: s(fd, "assessor"), formal_ref: "" },
        fd.getAll("system_ids").map(Number), !!fd.get("carry_latest"));
      const msg = `Started ${r.made.length} assessment(s)${r.made.some((m) => m.carried) ? ` (${r.made.filter((m) => m.carried).length} from each system's latest completed one)` : ""}.${r.refused.length ? ` Not started for ${r.refused.length}: ${r.refused.slice(0, 5).map((x) => `${x.system}: ${x.why}`).join(" ")}` : ""}`;
      if (!r.made.length) throw new Error(msg);
      return msg;
    }
    if (op === "set-results") {
      const n2 = setProfileResults(u, id, fd.getAll("refs").map(String), { result: s(fd, "bulk_result"), note: String(fd.get("bulk_note") ?? ""), justification: String(fd.get("bulk_note") ?? "") });
      return `Recorded ${s(fd, "bulk_result")} for ${n2} requirement(s).`;
    }
    if (op === "inherit") return inheritProfileResults(u, id, fd.getAll("refs").map(String).concat(s(fd, "req_ref") ? [s(fd, "req_ref")] : []));
    if (op === "request-evidence") {
      const ids = requestProfileEvidence(u, id, fd.getAll("refs").map(String), { assignee_id: n(fd, "owner_id"), title: s(fd, "evidence_title"), due_date: s(fd, "due_date") || null });
      return `Requested evidence for ${ids.length} requirement(s) (#${ids[0]}${ids.length > 1 ? ` to #${ids[ids.length - 1]}` : ""}). The system team answers them on the system's Evidence requests page.`;
    }
    if (op === "use-request") { const ref = useProfileRequestEvidence(u, id, n(fd, "request_id")); return `Recorded the accepted evidence on ${ref}. The result is unchanged: set it if the evidence settles it.`; }
    if (op === "import-results") {
      const f = fd.get("file");
      if (!(f instanceof File) || !f.size) throw new Error("Choose the results file (.csv or .xlsx).");
      if (f.size > 10 * 1024 * 1024) throw new Error("The file is larger than 10 MB.");
      const { rows } = readTable(f.name, Buffer.from(await f.arrayBuffer()), (row) => row.some((c) => /^requirement$/i.test((c ?? "").trim())));
      return importProfileResults(u, id, rows, !!fd.get("check_only"));
    }
    if (op === "submit") { return submitProfileAssessment(u, id, s(fd, "formal_ref")) === "Completed" ? "Completed under this system's single-person rule. It is now read-only." : "Submitted for review. It is read-only until someone else who may assess it approves or returns it."; }
    if (op === "return") { returnProfileAssessment(u, id, String(fd.get("note") ?? "")); return "Returned to the assessors with your note."; }
    if (op === "complete") { completeProfileAssessment(u, id, String(fd.get("note") ?? "")); return "Approved: the assessment is completed and read-only."; }
    if (op === "delete") { const pid = deleteProfileAssessment(u, id); return withParam(`/frameworks/profiles/${pid}`, "ok", "Assessment deleted. Nothing had been recorded in it."); }
    if (op === "assign") { const n2 = assignProfileRequirements(u, id, fd.getAll("refs").map(String), n(fd, "owner_id") || null, s(fd, "due_date")); return n(fd, "owner_id") ? `Assigned ${n2} requirement(s).` : `Cleared the owner of ${n2} requirement(s).`; }
    if (op === "reopen") { reopenProfileAssessment(u, id, String(fd.get("reason") ?? "")); return "Assessment reopened."; }
    throw new Error("Unknown action.");
  });
}

export async function libEvidenceAction(fd: FormData) {
  moduleForm("profiles");
  await handle(fd, async (u) => {
    const op = s(fd, "op");
    if (op === "add") { addLibEvidence(u, n(fd, "control_id"), { kind: s(fd, "kind"), title: s(fd, "title"), reference: s(fd, "reference"), source_product: s(fd, "source_product"), system_id: n(fd, "system_id") || null, artifact_id: n(fd, "artifact_id") || null, collected_on: s(fd, "collected_on"), valid_until: s(fd, "valid_until") }); return "Evidence added. It is used once someone else accepts it."; }
    if (op === "review") { reviewLibEvidence(u, n(fd, "evidence_id"), s(fd, "review"), String(fd.get("note") ?? "")); return "Review recorded."; }
    if (op === "delete") { deleteLibEvidence(u, n(fd, "evidence_id")); return "Evidence removed."; }
    throw new Error("Unknown action.");
  });
}

export async function threatIntelAction(fd: FormData) {
  await handle(fd, async (u) => {
    const op = s(fd, "op"), id = n(fd, "feed_id");
    if (op === "feed-add") { saveTiFeed(u, { name: s(fd, "name"), api_root: s(fd, "api_root"), collection_id: s(fd, "collection_id"), auth: s(fd, "auth"), username: s(fd, "username"), secret_env: s(fd, "secret_env"), schedule_hours: s(fd, "schedule_hours") }); return "Feed added. Check it, then pull."; }
    if (op === "feed-check") return checkTiFeed(u, id);
    if (op === "feed-pull") return pullTiFeed(u, id);
    if (op === "feed-enable" || op === "feed-disable") { setTiFeedEnabled(u, id, op === "feed-enable"); return op === "feed-enable" ? "Feed enabled." : "Feed disabled."; }
    if (op === "feed-reset") { resetTiFeedCursor(u, id); return "The next pull starts from the beginning of the collection."; }
    if (op === "feed-delete") { deleteTiFeed(u, id); return "Feed deleted. The objects it brought stay."; }
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose a STIX 2.1 bundle (.json).");
    if (f.size > 50 * 1024 * 1024) throw new Error("The file is larger than 50 MB.");
    return importStixBundle(u, { name: path.basename(f.name), data: Buffer.from(await f.arrayBuffer()) });
  });
}

/* ---------- required training and qualifications (AT-2, AT-3, AT-4) ---------- */

export async function saveCourseAction(fd: FormData) {
  moduleForm("training");
  await handle(fd, async () => {
    const a = await requireAdmin();
    const id = n(fd, "course_id") || undefined;
    if (s(fd, "op") === "delete" && id) { await deleteCourse(a, id); return "Course deleted."; }
    await saveCourse(a, { id, name: s(fd, "name"), kind: s(fd, "kind"), months: Number(s(fd, "months_valid") || "0"), audience: fd.getAll("audience").map(String), description: s(fd, "description"), active: !!fd.get("active") });
    return id ? "Course saved." : "Course added.";
  });
}

export async function recordTrainingAction(fd: FormData) {
  moduleForm("training");
  await handle(fd, async () => {
    const a = await requireAdmin();
    if (s(fd, "op") === "delete") { await deleteCompletion(a, n(fd, "record_id")); return "Completion record deleted."; }
    const r = await recordCompletion(a, { user_id: n(fd, "user_id"), course_id: n(fd, "course_id"), completed_on: s(fd, "completed_on"), expires_on: s(fd, "expires_on"), reference: s(fd, "reference") });
    return `Recorded ${r.course} for ${r.username}.`;
  });
}

export async function importTrainingAction(fd: FormData) {
  moduleForm("training");
  await handle(fd, async () => {
    const a = await requireAdmin();
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new Error("Choose the spreadsheet (.csv or .xlsx).");
    if (f.size > 10 * 1024 * 1024) throw new Error("File is larger than 10 MB.");
    const { rows } = readTable(f.name, Buffer.from(await f.arrayBuffer()), (row) => row.some((c) => /^(user ?name|login|account|e-?mail)$/i.test((c ?? "").trim())));
    return withParam("/admin/training", "ok", await importCompletions(a, rows, !!fd.get("check_only")));
  });
}

export async function recordAuditReviewAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const { summary, chainOk } = await recordAuditReview(a, { toId: Number(fd.get("to_id")), notes: String(fd.get("notes") ?? ""), followUp: String(fd.get("follow_up") ?? ""), needsFollowUp: !!fd.get("needs_follow_up") });
    return withParam("/admin/audit/review#history", "ok", `Review recorded: ${summary.total} entr${summary.total === 1 ? "y" : "ies"}, ${summary.notable} notable.${chainOk ? "" : " The audit chain did not verify: see the Audit log page."}`);
  });
}

export async function saveAuditReviewEveryAction(fd: FormData) {
  await handle(fd, async () => {
    const a = await requireAdmin();
    const n = saveReviewEvery(a, fd.get("every_days"));
    return withParam("/admin/audit/review", "ok", `Reviews are now due every ${n} day${n === 1 ? "" : "s"}.`);
  });
}

export async function saveViewAction(fd: FormData) {
  await handle(fd, async () => {
    const u = await requireUser();
    let spec: unknown = {};
    try { spec = JSON.parse(String(fd.get("spec") ?? "{}")); } catch { throw new Error("The report settings could not be read. Build the report again."); }
    const id = await saveView(u, { id: Number(fd.get("view_id")) || undefined, name: String(fd.get("name") ?? ""), spec, shared: !!fd.get("shared") });
    return `/reports?view=${id}&ok=${encodeURIComponent("View saved.")}`;
  });
}

export async function deleteViewAction(fd: FormData) {
  await handle(fd, async () => {
    const u = await requireUser();
    const name = await deleteView(u, Number(fd.get("view_id")));
    return withParam("/reports", "ok", `Deleted the view ${name}.`);
  });
}

/* ---------- Collaboration tools (Jira, ServiceNow, Teams, SharePoint) ---------- */

export async function saveCollabTarget(fd: FormData) {
  await handle(fd, async (u) => {
    const config: Record<string, string> = {};
    for (const [k, x] of fd.entries()) if (k.startsWith("cfg_") && typeof x === "string") config[k.slice(4)] = config[k.slice(4)] ? `${config[k.slice(4)]},${x}` : x;
    const id = await saveTarget(u, { id: n(fd, "target_id") || null, kind: s(fd, "kind"), name: s(fd, "name"), config, enabled: fd.get("enabled") === "on" });
    return withParam(`/admin/collaboration#t-${id}`, "ok", fd.get("enabled") === "on" ? "Saved and turned on. Test the connection." : "Saved. It stays off until you turn it on.");
  });
}

export async function deleteCollabTarget(fd: FormData) {
  await handle(fd, async (u) => { await deleteTarget(u, n(fd, "target_id")); return "Connection removed. Tickets and files already in the other tool are left as they are."; });
}

export async function testCollabTarget(fd: FormData) {
  await handle(fd, async (u) => testTarget(u, n(fd, "target_id")));
}

export async function sendToCollab(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd), type = s(fd, "record_type");
    const made = type === "change" ? await pushChange(u, id, n(fd, "record_id"), n(fd, "target_id")) : await pushPoam(u, id, n(fd, "record_id"), n(fd, "target_id"));
    return `Created ${made.key}.`;
  });
}

export async function refreshCollab(fd: FormData) {
  await handle(fd, async (u) => refreshLinks(u, sysId(fd), s(fd, "record_type") === "change" ? "change" : "poam", n(fd, "record_id")));
}

export async function unlinkCollab(fd: FormData) {
  await handle(fd, async (u) => { await unlink(u, sysId(fd), n(fd, "link_id")); return "Link removed. The ticket itself is unchanged."; });
}

/** Import a file from a SharePoint or OneDrive folder as an artifact: screened like an upload, then stored. */
export async function importFromSharePoint(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd); assertRole(u, id, [...EDITOR_ROLES, "SCA"], "import artifacts");
    const got = await spDownload(u, id, n(fd, "target_id"), s(fd, "item_id"));
    screenFiles(u, { name: `SharePoint: ${got.target.name}`, system_id: id }, [{ name: got.name, data: got.data }]);
    const category = pickOne(fd, "category", ARTIFACT_CATEGORIES, "Category", "Evidence");
    const [aid] = await storeArtifacts(u, id, [new File([new Uint8Array(got.data)], got.name)], {
      control_id: s(fd, "control_id") ? cidFor(id, s(fd, "control_id")) : null, poam_id: null, assessment_id: null, evidence_request_id: null, title: s(fd, "title"), category,
      expires_at: artifactReviewDate(null, category, new Date().toISOString().slice(0, 10)),
    });
    if (aid) await linkImported(u, id, got.target, aid, got);
    return `Imported ${got.name} as an artifact.`;
  });
}

export async function copyArtifactToSharePoint(fd: FormData) {
  await handle(fd, async (u) => {
    const id = sysId(fd);
    const where = await spUpload(u, id, n(fd, "target_id"), n(fd, "artifact_id"), (stored) => fs.readFileSync(path.join(UPLOAD_DIR, path.basename(stored))));
    return `Stored in SharePoint as ${where}.`;
  });
}
