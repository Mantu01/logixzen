export type EngineId =
  | "sqlite"
  | "postgres"
  | "mysql"
  | "sqlserver";

export type InstallMethod =
  | "bundled"
  | "driver"
  | "native"
  | "native-windows"
  | "native-macos";

export type EngineDialect =
  | "sqlite"
  | "postgres"
  | "mysql"
  | "tsql";

export type OsFamily = "windows" | "macos" | "other";

export type CpuArch = "x64" | "arm64" | "other";

export type Probe<T> = { known: true; value: T } | { known: false };

export type LifecycleStatus =
  | "not-installed"
  | "installing"
  | "ready"
  | "stopped"
  | "needs-repair"
  | "failed";

type JobState =
  | "queued"
  | "running"
  | "waiting-for-user"
  | "cancelled"
  | "failed"
  | "succeeded"
  | "interrupted";

export type JobKind =
  | "install"
  | "activate"
  | "uninstall"
  | "verify"
  | "switch"
  | "repair";

export type FailureCode =
  | "prerequisite"
  | "permission"
  | "conflict"
  | "runtime"
  | "unknown";

export type RecoveryActionId =
  | "retry"
  | "choose-different-engine"
  | "open-logs";

interface RuntimeVersions {
  electron: string;
  node: string;
  chrome: string;
}

export interface DiskSpace {
  freeBytes: number;
  totalBytes: number;
}

export interface PlatformSnapshot {
  osFamily: OsFamily;
  arch: CpuArch;
  nativeArch: CpuArch;
  runtime: RuntimeVersions;
  totalMemoryBytes: number;
  dataDisk: Probe<DiskSpace>;
  tempDisk: Probe<DiskSpace>;
}

export interface VariantMetadata {
  displayName: string;
  publisher: string;
  purpose: string;
  technicalName: string;
  dialect: EngineDialect;
}

export interface VerificationResult {
  ok: boolean;
  checkedAt: string;
  detail?: string;
}

export interface EngineStorageUsage {
  practiceBytes?: number;
  dataBytes?: number;
}

export interface InstallationRecord {
  optionId: EngineOptionId;
  engine: EngineId;
  method: InstallMethod;
  variant: VariantMetadata;
  status: LifecycleStatus;
  installedVersion?: string;
  port?: number;
  dataLocation?: string;
  secretRef?: string;
  createdAt: string;
  updatedAt: string;
  lastVerification?: VerificationResult;
}

export interface JournalResourceRecord {
  files?: string[];
}

export interface InstallJournalEntry {
  jobId: string;
  kind: JobKind;
  optionId: EngineOptionId;
  startedAt: string;
  currentStageId?: string;
  currentStageIndex?: number;
  stageLabel?: string;
  resources?: JournalResourceRecord;
  measurements?: JobMeasurements;
  waitingAction?: string;
}

export interface InstallState {
  schemaVersion: number;
  installations: InstallationRecord[];
  activeOptionId?: EngineOptionId;
  journal?: InstallJournalEntry;
}

export type InstallStateIssue =
  | "state-corrupt"
  | "backup-restored"
  | "state-read-only"
  | "journal-interrupted";

export interface InstallStateLoad {
  state: InstallState;
  issues: InstallStateIssue[];
  readOnly: boolean;
}

type JobStageStatus =
  | "pending"
  | "running"
  | "succeeded"
  | "failed"
  | "skipped"
  | "cancelled";

export interface JobStage {
  id: string;
  label: string;
  status: JobStageStatus;
  irreversible?: boolean;
}

export type ProgressMeasure =
  | { determinate: false }
  | {
      determinate: true;
      bytesDone: number;
      bytesTotal: number;
      percent: number;
    };

interface JobMeasurements {
  download?: ProgressMeasure;
}

export interface OperationFailure {
  code: FailureCode;
  cause: string;
  recovery: RecoveryActionId[];
  detail?: string;
}

export interface Job {
  id: string;
  kind: JobKind;
  engine: EngineId;
  optionId?: EngineOptionId;
  state: JobState;
  stages: JobStage[];
  currentStageIndex: number;
  measurements: JobMeasurements;
  warnings: string[];
  failure?: OperationFailure;
  createdAt: string;
  updatedAt: string;
  elapsedMs?: number;
  waitingAction?: string;
  rollbackResources?: JournalResourceRecord;
}

export interface StartJobRequest {
  optionId: EngineOptionId;
  kind: JobKind;
}

export interface ProgressEvent {
  jobId: string;
  sequence: number;
  stageId: string;
  stageIndex: number;
  measure: ProgressMeasure;
  activity: string;
  canCancel: boolean;
  status: JobState;
  elapsedMs?: number;
  waitingAction?: string;
}

export type BridgeResult<T> =
  | { ok: true; data: T }
  | { ok: false; failure: OperationFailure };

export type EngineOptionId =
  | "sqlite"
  | "postgres"
  | "mysql"
  | "sqlserver";

export type CatalogPlatform =
  | "windows-x64"
  | "windows-arm64"
  | "macos-x64"
  | "macos-arm64";

interface PackageSize {
  downloadBytes: number;
  installedBytes?: number;
}

interface EngineCapabilities {
  backup: boolean;
  portConfig: boolean;
  introspection: boolean;
  multipleInstances: boolean;
}

type ElevationNeed = "never" | "required";

type RestartNeed = "never" | "may-be-required";

export interface EngineCatalogEntry {
  id: EngineOptionId;
  engine: EngineId;
  displayName: string;
  advancedName: string;
  publisher: string;
  method: InstallMethod;
  purpose: string;
  dialect: EngineDialect;
  license: string;
  pin: string;
  sourceUrl: string;
  verification: string;
  platforms: CatalogPlatform[];
  sizes: Partial<Record<CatalogPlatform, PackageSize>>;
  minMemoryBytes?: number;
  recommendedMemoryBytes?: number;
  minDiskBytes?: number;
  elevation: ElevationNeed;
  restart: RestartNeed;
  capabilities: EngineCapabilities;
  recommended: boolean;
  bundled?: boolean;
}

export type RequirementKind =
  | "platform"
  | "os-version"
  | "memory"
  | "disk";

type RequirementStatus = "met" | "warn" | "unmet" | "unknown";

export interface RequirementCheck {
  kind: RequirementKind;
  status: RequirementStatus;
}

export interface EngineOffer {
  entry: EngineCatalogEntry;
  visible: boolean;
  checks: RequirementCheck[];
}
