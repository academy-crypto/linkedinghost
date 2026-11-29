/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

export {
  linkedinProvider,
  escapeLittleText,
  linkedinPostUrl,
  linkedinAuthorizeUrl,
  linkedinExchangeCode,
  linkedinVerify,
  LINKEDIN_VERSION,
  LINKEDIN_VIDEO_MIMES,
} from "./providers/linkedin.ts";

export {
  xProvider,
  xPostUrl,
  xAuthorizeUrl,
  xExchangeCode,
  xVerify,
  generateCodeVerifier,
  codeChallenge,
  packXPendingSecret,
  unpackXPendingSecret,
  X_SCOPES,
  X_MAX_IMAGES,
} from "./providers/x.ts";

export {
  threadsProvider,
  threadsAuthorizeUrl,
  threadsExchangeCode,
  threadsVerify,
  threadsPostUrl,
  isThreadsPermalink,
  threadsPermalinkForMedia,
  threadsUpstreamError,
  threadsInspectToken,
  threadsResolveIdentity,
  THREADS_MAX_IMAGES,
  THREADS_API_VERSION,
} from "./providers/threads.ts";
export type { ThreadsTokenFacts } from "./providers/threads.ts";

export {
  blueskyProvider,
  blueskyCreateSession,
  buildLinkFacets,
  sanitizeBlueskyPdsHost,
  jwtExpiryMs,
} from "./providers/bluesky.ts";

export {
  mastodonProvider,
  mastodonRegisterApp,
  mastodonAuthorizeUrl,
  mastodonVerifyCredentials,
  mastodonExchangeCode,
  mastodonInstanceLimits,
  sanitizeMastodonInstanceUrl,
  waitForMastodonMedia,
} from "./providers/mastodon.ts";
export type { MastodonInstanceLimits } from "./providers/mastodon.ts";

export {
  zernioProviderFor,
  buildZernioPostBody,
  ZERNIO_POLL_INTERVAL_MS,
  ZERNIO_MAX_POLLS,
} from "./providers/zernio.ts";

export {
  getProvider,
  providerFor,
  estimateKeyFor,
  validateAcrossPlatforms,
} from "./providers/registry.ts";
export type { ConnectionLike, PlatformValidationTarget } from "./providers/registry.ts";

export {
  zernioProfileId,
  zernioEntryAccountId,
  isZernioAccountDead,
  zernioHttpError,
  probePublishAccess,
  zernioApiMessage,
  listProfiles,
  listAccounts,
  connectUrl,
  createPost,
  getPost,
} from "./zernio.ts";
export type {
  ZernioProfile,
  ZernioAccount,
  ZernioPlatformEntry,
  ZernioPost,
} from "./zernio.ts";

export {
  MAX_PUBLISH_ATTEMPTS,
  VIDEO_PROCESSING_DEADLINE_MS,
  retryDelayMs,
  isThreadsPermissionFailure,
  isAuthFailure,
  isFailureRetryable,
  statusAfterFailedPublish,
  isRetryableError,
} from "./pipeline/retry.ts";

export {
  LINKEDIN_MAX_CHARS,
  THREADS_MAX_CHARS,
  X_MAX_CHARS,
  X_URL_WEIGHT,
  validateLinkedinText,
  validateThreadsText,
  validateXText,
  validateBlueskyText,
  validateMastodonText,
  countGraphemes,
  mastodonWeightedLength,
  xWeightedLength,
} from "./domain/validation/text.ts";

export {
  X_LONG_POST_MAX,
  X_FOLD,
  isPaidXSubscription,
  xLimitFor,
  storedXLimit,
} from "./domain/x-limits.ts";
export type { XLimitMeta } from "./domain/x-limits.ts";

export {
  parseXPostUrl,
  trailingXQuote,
  attachXQuote,
  strayXPostLinks,
  moveXPostLinkToEnd,
  swapXQuote,
  keepXQuoteOnX,
  shareXQuote,
  quotedPostText,
  quotableXPosts,
} from "./domain/x-quote.ts";
export type { XPostRef, XQuote, QuotableTarget } from "./domain/x-quote.ts";

export {
  LINKEDIN_MAX_IMAGES,
  LINKEDIN_MAX_IMAGE_BYTES,
  BLUESKY_MAX_IMAGE_BYTES,
  THREADS_MAX_IMAGE_BYTES,
  X_MAX_IMAGE_BYTES,
  X_MAX_GIF_BYTES,
  MAX_IMAGE_BYTES,
  MAX_IMAGES_PER_SEGMENT,
  MAX_VIDEO_BYTES,
  ALLOWED_IMAGE_MIMES,
  detectImageMime,
  validateImageUpload,
  validateVideoUpload,
  mediaSizeProblem,
  imageOverCap,
  videoMixProblem,
  canAttachMoreImages,
  remapSegmentIndexAfterRemoval,
  groupMediaBySegment,
} from "./domain/media-limits.ts";
export type {
  MediaValidationOk,
  MediaValidationErr,
  MediaValidationResult,
} from "./domain/media-limits.ts";

export {
  extractFirstUrl,
  extractUrls,
  cleanUrl,
  shouldAttachLinkCard,
  previewDomain,
  safeHttpUrl,
} from "./domain/links.ts";

export { isBlockedInstanceHost, isPrivateIpv4 } from "./domain/instance-host.ts";

export {
  utf8Bytes,
  utf8ByteLength,
  bytesToHex,
  hexToBytes,
  bytesToBase64,
  base64ToBytes,
  randomBytes,
  randomHex,
  timingSafeEqual,
} from "./domain/bytes.ts";

export { fnv1a } from "./domain/hash.ts";

export { OAUTH_PENDING_TTL_MS, OAUTH_PENDING_TTL_MINUTES } from "./domain/oauth-pending.ts";

export {
  PLATFORM_ORDER,
  PREVIEW_PRIORITY,
  platformRank,
  supportsThreads,
  platformName,
  platformNames,
  displayHandle,
  displayHost,
  accountLabel,
} from "./domain/platforms.ts";

export {
  joinThreadTexts,
  joinThreadSegments,
  splitThreadSegments,
  resolvePublishSegments,
  flattenThreadBody,
  maxThreadSegmentLength,
  updateSegment,
  addSegment,
  removeSegment,
  buildPreviewModel,
  reorderSegments,
  splitAtMarkers,
  remapSegmentIndexAfterInsert,
  remapSegmentIndexAfterReorder,
  THREAD_DELIMITER,
  SPLIT_MARKER,
} from "./domain/thread-segments.ts";
export type { PreviewPlatform, PreviewIdentity, PreviewModel } from "./domain/thread-segments.ts";

export {
  MAX_AUTO_SEGMENTS,
  splitLongText,
  splitTextIntoSegments,
} from "./domain/text-split.ts";
export type { SplitTextOptions } from "./domain/text-split.ts";

export {
  THREADS_META_AUTH_CODES,
  formatThreadsMetaMarker,
  parseThreadsMetaMarker,
  hasThreadsPermissionText,
  isThreadsAuthFailure,
  isThreadsMediaFetchFailure,
} from "./domain/threads-error.ts";

export { TID_RE, encodeTid, targetRecordKey } from "./domain/tid.ts";

export {
  POLL_MIN_OPTIONS,
  POLL_MAX_OPTIONS,
  POLL_MAX_OPTION_CHARS,
  POLL_MIN_EXPIRY,
  POLL_MAX_EXPIRY,
  validatePollConfig,
  parsePollConfig,
} from "./domain/poll.ts";
export type { PollConfig } from "./domain/poll.ts";

export {
  ZERNIO_API_BASE,
  ZERNIO_API_KEYS_URL,
  ZERNIO_PENDING_MARKER,
  toZernioPlatform,
  fromZernioPlatform,
  isZernioConnection,
  zernioRequestId,
} from "./domain/zernio.ts";

export { zernioLink } from "./domain/zernio-links.ts";

export {
  STALE_CLAIM_MS,
  LEASE_REFRESH_MS,
  isFreshPublishing,
  selectDueScheduledTargets,
} from "./domain/due-jobs.ts";
export type { SchedulableTarget } from "./domain/due-jobs.ts";

export { humanizedCause, humanizeError } from "./domain/human-error.ts";

export {
  factsOfMedia,
  videoIssues,
  firstVideoError,
  formatDuration,
  PROCESSING_MARK,
} from "./domain/video-rules.ts";

export type { VideoFacts, VideoRuleMeta, VideoIssue } from "./domain/video-rules.ts";

export {
  ProviderError,
  PublishPartialError,
  unconfirmedPostError,
  processingError,
  classifyProviderError,
  providerErrorForStatus,
  resumedVideoState,
  mediaByteLength,
  UNCONFIRMED_POST_MARK,
  PLATFORM_IDS,
  isPlatformId,
} from "./providers/types.ts";

export type {
  PlatformId,
  MediaAttachment,
  NormalizedPost,
  PlatformProvider,
  MediaStore,
  MediaReader,
  ConnectionCredentials,
  ConnectionMeta,
  FetchLike,
  PublishResult,
  PublishPending,
  PublishResume,
  PublishCheckpoint,
  ParkedVideo,
  ProviderErrorCode,
  ValidationIssue,
} from "./providers/types.ts";

export {
  providerFetch,
  timedFetch,
  PROVIDER_FETCH_TIMEOUT_MS,
  PROVIDER_UPLOAD_TIMEOUT_MS,
} from "./providers/timed-fetch.ts";

export {
  isVideoAttachment,
  segmentVideo,
  videoFactsOf,
  videoValidation,
  requireMediaReader,
  readVideoSlice,
  storedVideoSize,
  pollVideo,
  fixedLengthBody,
  wrapStream,
  PART_UPLOAD_MS,
  MISSING_VIDEO_MESSAGE,
} from "./providers/video.ts";

export {
  fetchOpenGraph,
  fetchOgImage,
  parseOpenGraphHtml,
  readCappedBody,
  decodeHtmlEntities,
  OG_HTML_MAX_BYTES,
  OG_IMAGE_MAX_BYTES,
} from "./opengraph.ts";

export type { OpenGraphData, FetchedOgImage } from "./opengraph.ts";

export {
  fetchLinkCard,
  fetchXPostCard,
  fetchXPostPreview,
  parseOEmbedHtml,
} from "./x-post-preview.ts";

export type { XPostDetails, XPostPreview } from "./x-post-preview.ts";
