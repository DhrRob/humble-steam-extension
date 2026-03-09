function processGameItems() {
    const selectors = ['.item-title', '.tier-item-title', '.text-holder h2', '.item-title-text'];
    const titleElements = document.querySelectorAll(selectors.join(', '));

    titleElements.forEach(titleEl => {
        if (titleEl.dataset.steamProcessed === "true") return;
        titleEl.dataset.steamProcessed = "true";

        const gameName = titleEl.textContent.trim();
        if (!gameName) return;

        let itemContainer = titleEl.closest('.tier-item-view, .item-view, .js-item-details, .js-tier-item, .item-capsule, .bundle-item-container, li');
        if (!itemContainer) {
            itemContainer = titleEl.parentElement?.parentElement?.parentElement;
        }
        if (!itemContainer) return;

        const container = document.createElement('div');
        container.className = 'humble-steam-extension-container';
        container.innerHTML = `<div class="steam-loading">Fetching Steam stats...</div>`;

        titleEl.parentNode.insertBefore(container, titleEl.nextSibling);

        chrome.runtime.sendMessage({ action: 'fetchSteamData', gameName }, (response) => {
            // Only show the fatal error UI if we don't even have an appId (e.g. rate limit or game not found)
            if (!response || (response.error && !response.appId)) {
                const errorReason = (response && response.error) ? response.error : 'Unknown error';
                container.innerHTML = `<div class="steam-not-found" title="Reason: ${errorReason}">Steam info unavailable (${errorReason})</div>`;
                return;
            }

            // Determine what to show for reviews, or fallback to a SteamDB link
            let reviewsHtml = '';
            if (response.reviewScoreDesc) {
                const reviewClass = getReviewColorClass(response.reviewScoreDesc);
                reviewsHtml = `
                    <span class="steam-reviews ${reviewClass}" title="${(response.totalPositive || 0).toLocaleString()} out of ${(response.totalReviews || 0).toLocaleString()} reviews are positive.">
                        ${response.reviewScoreDesc}
                        ${response.totalReviews > 0 ? `(${response.percentPositive}%)` : ''}
                    </span>
                `;
            } else {
                // SteamDB Fallback Link if reviews are missing
                reviewsHtml = `
                    <span class="steam-store-link steamdb-fallback-link" title="Check SteamDB for stats" role="button" tabindex="0" style="color: #4cc2ff;">
                        SteamDB Stats
                    </span>
                `;
            }

            // Build the dynamic badge HTML based on what we found
            let badgesHtml = '';

            if (response.deckStatus && response.deckStatus !== 'Unknown') {
                const deckClass = response.deckStatus === 'Verified' ? 'deck-verified' : (response.deckStatus === 'Playable' ? 'deck-playable' : 'deck-unsupported');
                badgesHtml += `<span class="steam-badge ${deckClass}" title="Steam Deck Status: ${response.deckStatus}">
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><rect x="2" y="6" width="20" height="12" rx="3"/><circle cx="6" cy="12" r="1.5"/><circle cx="18" cy="12" r="1.5"/></svg>
                    Deck ${response.deckStatus}
                </span>`;
            }

            if (response.playerCount !== undefined && response.playerCount > 0) {
                badgesHtml += `<span class="steam-badge badge-players" title="Current Players Online">
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
                    ${response.playerCount.toLocaleString()} In-Game
                </span>`;
            }

            if (response.hasCards) {
                badgesHtml += `<span class="steam-badge badge-feature" title="Has Steam Trading Cards">
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M4 6h12v12H4zM18 4h-2v14H6v2h12V4z"/></svg> Cards
                </span>`;
            }

            // Inject the final two-row UI
            container.innerHTML = `
                <div class="steam-primary-row">
                    <span class="steam-store-link main-steam-link" title="Open in Steam Store" role="button" tabindex="0">
                        <svg viewBox="0 0 24 24" width="13" height="13" class="steam-icon"><path d="M12 0C5.373 0 0 5.373 0 12c0 6.628 5.373 12 12 12 6.628 0 12-5.373 12-12C24 5.373 18.628 0 12 0zm5.636 7.425c.01-.013.018-.026.027-.038a3.178 3.178 0 0 1 .494.613L16.49 9.17c-.126-.263-.298-.492-.513-.675-.214-.183-.464-.316-.732-.394a2.296 2.296 0 0 0-1.874.126c-.287.15-.522.383-.676.666-.153.284-.216.608-.182.932.034.323.167.625.38.868.212.242.49.408.8.475.31.066.634.032.932-.098a2.3 2.3 0 0 0 1.258-1.22l2.12-1.23c.09.124.167.257.23.4.085.195.14.402.164.614.024.212.015.426-.027.635a3.12 3.12 0 0 1-.502 1.157c-.157.23-.35.432-.572.597a3.02 3.02 0 0 1-.806.425c-.296.1-.606.143-.918.128a3.116 3.116 0 0 1-1.127-.306c-.347-.16-.65-.39-.893-.674a2.915 2.915 0 0 1-.58-.962 3.16 3.16 0 0 1-.168-1.17 3.028 3.028 0 0 1 .318-1.118c.16-.34.384-.636.656-.867.273-.23.585-.4.922-.497.338-.098.694-.12 1.05-.065.355.056.696.184 1.002.378zM8.336 12.35c-1.353 0-2.45 1.097-2.45 2.45s1.097 2.45 2.45 2.45 2.45-1.097 2.45-2.45-1.097-2.45-2.45-2.45zm0 3.7c-.69 0-1.25-.56-1.25-1.25s.56-1.25 1.25-1.25 1.25.56 1.25 1.25-.56 1.25-1.25 1.25zm7.323-5.322l-3.328 1.93c-.244.142-.516.216-.795.216-.484 0-.946-.192-1.288-.535A1.82 1.82 0 0 1 9.71 11.05a1.82 1.82 0 0 1 .536-1.287c.342-.343.805-.536 1.29-.536.278 0 .55.074.794.215l3.33-1.928zm-4.485 2.82c-.22.127-.478.172-.728.126-.25-.045-.48-.168-.646-.348-.167-.18-.266-.418-.28-.67-.015-.252.057-.498.203-.703.146-.205.35-.355.59-.423.24-.068.496-.048.724.056.228.104.422.28.544.496.12.216.162.468.12.715l3.22 1.865a2.235 2.235 0 0 1-.822.84 2.25 2.25 0 0 1-1.127.306 2.256 2.256 0 0 1-1.127-.306c-.347-.16-.65-.39-.893-.674z" fill="currentColor"/></svg>
                        Steam
                    </span>
                    <span class="steam-divider">•</span>
                    ${reviewsHtml}
                    ${response.price ? `<span class="steam-divider">•</span><span class="steam-price">${response.price}</span>` : ''}
                </div>
                ${badgesHtml ? `<div class="steam-badges-row">${badgesHtml}</div>` : ''}
            `;

            // Add event listener to the main Steam link
            const steamLink = container.querySelector('.main-steam-link');
            if (steamLink) {
                steamLink.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    window.open(response.url, '_blank', 'noopener,noreferrer');
                });
            }

            // Add event listener to the SteamDB fallback link (if it is showing)
            const steamDbLink = container.querySelector('.steamdb-fallback-link');
            if (steamDbLink) {
                steamDbLink.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    window.open(`https://steamdb.info/app/${response.appId}/`, '_blank', 'noopener,noreferrer');
                });
            }
        });
    });
}

function getReviewColorClass(desc) {
    const text = (desc || '').toLowerCase();
    if (text.includes('overwhelmingly positive') || text.includes('very positive') || text.includes('mostly positive')) {
        return 'review-positive';
    } else if (text.includes('mixed')) {
        return 'review-mixed';
    } else if (text.includes('negative')) {
        return 'review-negative';
    }
    return 'review-neutral';
}

processGameItems();

const observer = new MutationObserver(() => {
    processGameItems();
});
observer.observe(document.body, { childList: true, subtree: true });
