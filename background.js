/**
 * Humble Steam Links & Reviews - Background Service Worker
 * * This script handles all API communication with Steam.
 * It uses a sequential queue and exponential backoff to respect Steam's rate limits,
 * and persistent local storage to minimize unnecessary network traffic.
 */

// A queue system to prevent hitting Steam's rate limit (HTTP 429)
let fetchQueue = Promise.resolve();
const delay = (ms) => new Promise(res => setTimeout(res, ms));

// Eco-friendly fetch wrapper: gently handles rate limits with exponential backoff
// Reduces redundant requests and server-side energy consumption.
async function fetchWithRetry(url, maxRetries = 3, baseDelay = 1500) {
    for (let i = 0; i < maxRetries; i++) {
        try {
            const res = await fetch(url);
            if (res.status === 429) {
                console.warn(`Rate limited on ${url}. Retrying in ${baseDelay * Math.pow(2, i)}ms...`);
                await delay(baseDelay * Math.pow(2, i));
                continue;
            }
            return res;
        } catch (error) {
            if (i === maxRetries - 1) throw error;
            await delay(baseDelay * Math.pow(2, i));
        }
    }
    return fetch(url);
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'fetchSteamData') {
        const cleanName = request.gameName.replace(/®|™|©/g, '').replace(/\(.*?\)/g, '').trim();

        // Check persistent local storage cache FIRST
        chrome.storage.local.get(cleanName).then(cacheResult => {
            const cached = cacheResult[cleanName];
            const ONE_DAY_MS = 24 * 60 * 60 * 1000;

            if (cached && (Date.now() - cached.timestamp < ONE_DAY_MS)) {
                // Return cached data instantly
                sendResponse(cached.data);
            } else {
                // Not cached or expired: Queue the API fetch
                fetchQueue = fetchQueue
                    .then(() => delay(1000))
                    .then(() => handleSteamDataFetch(cleanName))
                    .then(sendResponse)
                    .catch((err) => {
                        console.error("Fetch failure:", err);
                        sendResponse({ error: 'Internal Error' });
                    });
            }
        });

        return true; // Keep message channel open for async response
    }
});

async function handleSteamDataFetch(cleanName) {
    try {
        // 1. Resolve Game Name to App ID
        const searchRes = await fetchWithRetry(`https://steamcommunity.com/actions/SearchApps/${encodeURIComponent(cleanName)}`);

        if (!searchRes.ok) return { error: 'Steam communication error' };

        const searchData = await searchRes.json();
        if (!searchData || searchData.length === 0) {
            const notFoundResult = { error: 'Not found on Steam' };
            // Cache the "not found" state to prevent redundant lookups
            await chrome.storage.local.set({
                [cleanName]: {
                    data: notFoundResult,
                    timestamp: Date.now()
                }
            });
            return notFoundResult;
        }

        const app = searchData[0];
        const appId = app.appid;
        const storeUrl = `https://store.steampowered.com/app/${appId}`;

        // 2. Fetch specific game metadata in parallel
        const [reviewsRes, detailsRes, playersRes, deckRes] = await Promise.all([
            fetchWithRetry(`https://store.steampowered.com/appreviews/${appId}?json=1&language=all&purchase_type=all`).catch(() => null),
            fetchWithRetry(`https://store.steampowered.com/api/appdetails?appids=${appId}`).catch(() => null),
            fetchWithRetry(`https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${appId}`).catch(() => null),
            fetchWithRetry(`https://store.steampowered.com/saleaction/ajaxgetdeckappcompatibilityreport?nAppID=${appId}`).catch(() => null)
        ]);

        let resultData = { appId, url: storeUrl };

        // 3. Process Review Data
        if (reviewsRes && reviewsRes.ok) {
            const reviewsData = await reviewsRes.json();
            if (reviewsData && reviewsData.query_summary) {
                const summary = reviewsData.query_summary;
                const totalReviews = summary.total_reviews || 0;
                resultData.reviewScoreDesc = summary.review_score_desc || 'No User Reviews';
                resultData.totalPositive = summary.total_positive || 0;
                resultData.totalReviews = totalReviews;
                resultData.percentPositive = totalReviews > 0 ? Math.round((summary.total_positive / totalReviews) * 100) : 0;
            }
        }

        // 4. Process Pricing & Cards
        resultData.price = '';
        resultData.hasCards = false;

        if (detailsRes && detailsRes.ok) {
            const detailsData = await detailsRes.json();
            if (detailsData[appId] && detailsData[appId].success) {
                const data = detailsData[appId].data;
                resultData.price = data.price_overview ? data.price_overview.final_formatted : (data.is_free ? 'Free' : '');
                if (data.categories) {
                    resultData.hasCards = data.categories.some(c => c.id === 29);
                }
            }
        }

        // 5. Process Player Count
        resultData.playerCount = 0;
        if (playersRes && playersRes.ok) {
            const playersData = await playersRes.json();
            if (playersData.response && playersData.response.result === 1) {
                resultData.playerCount = playersData.response.player_count;
            }
        }

        // 6. Process Steam Deck Status
        resultData.deckStatus = 'Unknown';
        if (deckRes && deckRes.ok) {
            const deckData = await deckRes.json();
            if (deckData && deckData.success === 1 && deckData.results) {
                const category = deckData.results.resolved_category;
                if (category === 2) resultData.deckStatus = 'Verified';
                else if (category === 3) resultData.deckStatus = 'Playable';
                else if (category === 4) resultData.deckStatus = 'Unsupported';
            }
        }

        // 7. Commit to persistent cache
        await chrome.storage.local.set({
            [cleanName]: {
                data: resultData,
                timestamp: Date.now()
            }
        });

        return resultData;

    } catch (error) {
        console.error('Steam data fetch failed:', error);
        return { error: 'Network Error' };
    }
}
