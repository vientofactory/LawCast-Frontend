import { apiClient } from '#lib/api/client.ts';
import type { SystemStats } from '#lib/types/api.ts';
import type { PageServerLoad } from './$types';
import { isDiffchainUiMockEnabled, getMockSystemStats } from '#lib/server/diffchain-ui-mock.ts';
import { toLoadErrorPayload } from '#lib/server/load-error.ts';

/**
 * /status renders webhooks, webPush, cache, archive, crawlers and ollama —
 * changeTracking, nodeRuntime and aiSummaryEnabled are not shown here and
 * stay off the serialized SSR payload (the home hero slices its own subset).
 */
function pickStatusStats(stats: SystemStats) {
	return {
		webhooks: stats.webhooks,
		cache: stats.cache,
		archive: stats.archive,
		...(stats.webPush ? { webPush: stats.webPush } : {}),
		...(stats.ollama ? { ollama: stats.ollama } : {}),
		...(stats.crawlers ? { crawlers: stats.crawlers } : {})
	};
}

export const load: PageServerLoad = async ({ fetch, depends }) => {
	depends('app:system-stats');
	if (isDiffchainUiMockEnabled()) {
		return {
			stats: getMockSystemStats(),
			fetchedAt: new Date().toISOString()
		};
	}

	try {
		const stats = await apiClient.getSystemStats(fetch);
		return {
			stats: pickStatusStats(stats),
			fetchedAt: new Date().toISOString()
		};
	} catch (err) {
		console.error('Failed to load status page data:', err);
		return {
			stats: {
				webhooks: { total: 0, active: 0, inactive: 0, efficiency: 0 },
				webPush: { total: 0, active: 0, inactive: 0, withFailures: 0 },
				cache: { size: 0, lastUpdated: null, maxSize: 10, isInitialized: false },
				archive: { count: 0, isDoneSync: null, legacyGenesisSeed: null },
				ollama: {
					enabled: false,
					configured: false,
					model: null,
					summary: {
						total: 0,
						success: 0,
						failed: 0,
						skipped: 0,
						successRate: 0,
						lastLatencyMs: null,
						lastSuccessAt: null,
						lastFailureAt: null,
						lastError: null
					},
					health: {
						status: 'unknown',
						lastCheckedAt: null,
						lastLatencyMs: null,
						availableModelCount: null,
						error: null
					}
				},
				crawlers: {
					palCrawler: {
						name: '국회 입법예고 크롤러 (PAL)',
						source: 'pal.assembly.go.kr',
						enabled: true,
						status: 'idle',
						lastRunAt: null,
						lastError: null,
						cron: { expression: '2-59/10 * * * *', intervalMs: 600000, description: '매 10분' }
					},
					nsmPendingCrawler: {
						name: '국민참여입법센터 크롤러 (NSM)',
						source: 'opinion.lawmaking.go.kr',
						enabled: true,
						status: 'idle',
						lastRunAt: null,
						lastError: null,
						listScan: {
							degraded: false,
							consecutiveZeroRowScans: 0,
							lastScanAt: null,
							lastScanItemCount: null,
							lastSuccessfulScanAt: null,
							lastSuccessfulScanItemCount: null,
							degradedSince: null,
							staleHours: null,
							description: null
						},
						cron: { expression: '6-59/20 * * * *', intervalMs: 1200000, description: '매 20분' }
					},
					archiveSync: { isRunning: false, runningPhases: [], phases: [], asyncApply: null },
					cronJobs: []
				}
			},
			fetchedAt: new Date().toISOString(),
			loadError: toLoadErrorPayload(
				err,
				'상태 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'
			)
		};
	}
};
