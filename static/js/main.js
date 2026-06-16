/* ==========================================================================
   BigQuery Release Pulse - Frontend Logic
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
    // --- Application State ---
    const state = {
        updates: [],           // Flattened individual updates
        filteredUpdates: [],   // Currently filtered updates
        selectedUpdateId: null, // ID of selected update
        filters: {
            search: '',
            type: 'all'        // 'all', 'Feature', 'Breaking', 'Issue', 'Change', 'Announcement'
        },
        lastUpdated: null,
        isCustomized: false    // Track if user manually edited the tweet
    };

    // --- DOM Elements ---
    const btnRefresh = document.getElementById('btn-refresh');
    const refreshIcon = btnRefresh.querySelector('.spinner-icon');
    const lastUpdatedText = document.getElementById('last-updated-text');
    
    // Stats cards
    const statAll = document.getElementById('stat-all');
    const statFeatures = document.getElementById('stat-features');
    const statIssues = document.getElementById('stat-issues');
    const statOther = document.getElementById('stat-other');
    
    const countAll = document.getElementById('count-all');
    const countFeatures = document.getElementById('count-features');
    const countIssues = document.getElementById('count-issues');
    const countOther = document.getElementById('count-other');
    
    // Filters
    const searchInput = document.getElementById('search-input');
    const searchClearBtn = document.getElementById('search-clear-btn');
    const filterTabs = document.querySelectorAll('.filter-tab');
    const activeFiltersInfo = document.getElementById('active-filters-info');
    const activeFiltersText = document.getElementById('active-filters-text');
    const btnClearFilters = document.getElementById('btn-clear-filters');
    const feedContainer = document.getElementById('feed-container');
    
    // Composer
    const composerEmpty = document.getElementById('composer-empty');
    const composerActive = document.getElementById('composer-active');
    const optDate = document.getElementById('opt-date');
    const optLink = document.getElementById('opt-link');
    const optTags = document.getElementById('opt-tags');
    const optTone = document.getElementById('opt-tone');
    const tweetTextarea = document.getElementById('tweet-textarea');
    const charCounter = document.getElementById('char-counter');
    const tweetPreviewText = document.getElementById('tweet-preview-text');
    
    // Actions
    const btnCopyTweet = document.getElementById('btn-copy-tweet');
    const btnShareTweet = document.getElementById('btn-share-tweet');
    const toastContainer = document.getElementById('toast-container');

    // --- Core Functions ---

    // Show Toast Notifications
    function showToast(message, type = 'info') {
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        
        let icon = '<i class="fa-solid fa-circle-info toast-icon"></i>';
        if (type === 'success') icon = '<i class="fa-solid fa-circle-check toast-icon"></i>';
        if (type === 'error') icon = '<i class="fa-solid fa-circle-exclamation toast-icon"></i>';
        
        toast.innerHTML = `
            ${icon}
            <span class="toast-message">${message}</span>
        `;
        
        toastContainer.appendChild(toast);
        
        // Remove toast after 4 seconds
        setTimeout(() => {
            toast.classList.add('removing');
            toast.addEventListener('animationend', () => {
                toast.remove();
            });
        }, 4000);
    }

    // Helper to format HTML to plain text for tweets
    function formatHtmlForTweet(html) {
        const div = document.createElement('div');
        div.innerHTML = html;
        
        // Format bullet points
        const lis = div.querySelectorAll('li');
        lis.forEach(li => {
            li.textContent = `• ${li.textContent.trim()}\n`;
        });
        
        // Add spacing for paragraphs and other blocks
        const blocks = div.querySelectorAll('p, h3, h4, ul');
        blocks.forEach(block => {
            block.textContent = `${block.textContent.trim()}\n`;
        });
        
        let text = div.textContent || div.innerText || '';
        // Clean up multi-newlines
        text = text.replace(/\n\s*\n/g, '\n').trim();
        return text;
    }

    // Parse feed entries into individual release items
    function processFeedData(entries) {
        const parser = new DOMParser();
        const processed = [];

        entries.forEach(entry => {
            const doc = parser.parseFromString(entry.content, 'text/html');
            const children = Array.from(doc.body.children);
            
            // If the entry content contains no tags or h3 elements, keep as a single update
            const h3Elements = doc.querySelectorAll('h3');
            if (h3Elements.length === 0) {
                processed.push({
                    id: entry.id + '_0',
                    date: entry.date,
                    type: 'Announcement',
                    html: entry.content,
                    text: doc.body.textContent.trim() || 'Details in link.',
                    link: entry.link
                });
                return;
            }

            // Split entry content by <h3> elements
            let currentType = '';
            let currentHTML = '';
            let index = 0;

            for (let i = 0; i < children.length; i++) {
                const child = children[i];
                
                if (child.tagName === 'H3') {
                    // Save the previous section if exists
                    if (currentType) {
                        processed.push({
                            id: `${entry.id}_${index++}`,
                            date: entry.date,
                            type: currentType,
                            html: currentHTML,
                            text: formatHtmlForTweet(currentHTML),
                            link: entry.link
                        });
                    }
                    currentType = child.textContent.trim();
                    currentHTML = '';
                } else {
                    currentHTML += child.outerHTML;
                }
            }
            
            // Add the final section
            if (currentType) {
                processed.push({
                    id: `${entry.id}_${index++}`,
                    date: entry.date,
                    type: currentType,
                    html: currentHTML,
                    text: formatHtmlForTweet(currentHTML),
                    link: entry.link
                });
            }
        });

        return processed;
    }

    // Update Dashboard Metrics
    function updateMetrics() {
        const counts = {
            all: state.updates.length,
            features: 0,
            issues: 0,
            other: 0
        };

        state.updates.forEach(up => {
            const type = up.type.toLowerCase();
            if (type.includes('feature')) {
                counts.features++;
            } else if (type.includes('breaking') || type.includes('issue')) {
                counts.issues++;
            } else {
                counts.other++;
            }
        });

        countAll.textContent = counts.all;
        countFeatures.textContent = counts.features;
        countIssues.textContent = counts.issues;
        countOther.textContent = counts.other;
    }

    // Fetch and Load Feed Releases
    async function fetchReleases(forceSilent = false) {
        if (!forceSilent) {
            feedContainer.innerHTML = `
                <div class="loading-state">
                    <div class="pulse-loader"></div>
                    <p>Fetching BigQuery release notes...</p>
                </div>
            `;
            refreshIcon.classList.add('spinning');
            btnRefresh.disabled = true;
            document.querySelector('.status-dot').classList.add('syncing');
            lastUpdatedText.textContent = 'Syncing...';
        }

        try {
            const response = await fetch('/api/releases');
            if (!response.ok) {
                throw new Error(`Server returned status ${response.status}`);
            }
            
            const data = await response.json();
            
            state.updates = processFeedData(data.entries);
            state.lastUpdated = new Date();
            
            // Format Last Updated Text
            const timeStr = state.lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            lastUpdatedText.textContent = `Last updated: Today at ${timeStr}`;
            
            updateMetrics();
            applyFilters();
            
            if (!forceSilent) {
                showToast('Release notes synced successfully', 'success');
            }
        } catch (error) {
            console.error('Error fetching release notes:', error);
            feedContainer.innerHTML = `
                <div class="error-state">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                    <h4>Failed to fetch releases</h4>
                    <p>${error.message || 'Check your network connection and try again.'}</p>
                    <button id="btn-retry-fetch" class="btn btn-primary">
                        <i class="fa-solid fa-arrows-rotate"></i> Retry
                    </button>
                </div>
            `;
            
            document.getElementById('btn-retry-fetch')?.addEventListener('click', () => fetchReleases());
            lastUpdatedText.textContent = 'Sync failed';
            showToast('Failed to fetch release notes', 'error');
        } finally {
            refreshIcon.classList.remove('spinning');
            btnRefresh.disabled = false;
            document.querySelector('.status-dot').classList.remove('syncing');
        }
    }

    // Filter & Search Logic
    function applyFilters() {
        const searchTerm = state.filters.search.toLowerCase().trim();
        const activeType = state.filters.type;

        state.filteredUpdates = state.updates.filter(up => {
            // 1. Type Filter
            if (activeType !== 'all') {
                if (activeType === 'Breaking') {
                    // Match breaking
                    if (up.type !== 'Breaking') return false;
                } else if (activeType === 'Issue') {
                    if (up.type !== 'Issue') return false;
                } else if (up.type !== activeType) {
                    return false;
                }
            }

            // 2. Search Text Filter
            if (searchTerm) {
                const textMatch = up.text.toLowerCase().includes(searchTerm);
                const typeMatch = up.type.toLowerCase().includes(searchTerm);
                const dateMatch = up.date.toLowerCase().includes(searchTerm);
                return textMatch || typeMatch || dateMatch;
            }

            return true;
        });

        // Toggle filter info banner
        if (searchTerm || activeType !== 'all') {
            activeFiltersInfo.style.display = 'flex';
            activeFiltersText.textContent = `Showing ${state.filteredUpdates.length} matching updates`;
        } else {
            activeFiltersInfo.style.display = 'none';
        }

        renderFeed();
    }

    // Render updates to HTML
    function renderFeed() {
        if (state.filteredUpdates.length === 0) {
            feedContainer.innerHTML = `
                <div class="empty-state">
                    <i class="fa-regular fa-folder-open"></i>
                    <h4>No releases found</h4>
                    <p>No release notes matched your active search queries or filter selections.</p>
                </div>
            `;
            return;
        }

        // Group updates by date
        const groups = {};
        state.filteredUpdates.forEach(up => {
            if (!groups[up.date]) {
                groups[up.date] = [];
            }
            groups[up.date].push(up);
        });

        // Render groups
        let feedHTML = '';
        for (const date in groups) {
            const groupUpdates = groups[date];
            
            feedHTML += `
                <div class="date-group">
                    <div class="date-header">
                        <h3>${date}</h3>
                        <div class="date-line"></div>
                        <span class="date-count-badge">${groupUpdates.length} ${groupUpdates.length === 1 ? 'update' : 'updates'}</span>
                    </div>
                    <div class="updates-list">
            `;

            groupUpdates.forEach(up => {
                const isSelected = (up.id === state.selectedUpdateId);
                const lowercaseType = up.type.toLowerCase();
                
                // Set appropriate icon based on type
                let typeIcon = 'fa-solid fa-circle-info';
                if (lowercaseType.includes('feature')) typeIcon = 'fa-solid fa-wand-magic-sparkles';
                if (lowercaseType.includes('breaking')) typeIcon = 'fa-solid fa-circle-exclamation';
                if (lowercaseType.includes('issue')) typeIcon = 'fa-solid fa-triangle-exclamation';
                if (lowercaseType.includes('change')) typeIcon = 'fa-solid fa-arrows-spin';
                if (lowercaseType.includes('announcement')) typeIcon = 'fa-solid fa-bullhorn';

                feedHTML += `
                    <div class="feed-card ${isSelected ? 'selected' : ''}" data-id="${up.id}">
                        <div class="card-header-row">
                            <span class="badge-tag ${lowercaseType}">
                                <i class="${typeIcon}"></i> ${up.type}
                            </span>
                            <div class="selection-indicator">
                                <i class="fa-solid fa-check"></i>
                            </div>
                        </div>
                        
                        <div class="card-content">
                            ${up.html}
                        </div>
                        
                        <div class="card-footer-row">
                            <span class="card-meta-date"><i class="fa-regular fa-clock"></i> Feed date: ${up.date}</span>
                            <div class="card-quick-actions">
                                <button class="card-btn-action action-share" data-id="${up.id}" title="Select and compose Tweet">
                                    <i class="fa-brands fa-x-twitter"></i> Select to Tweet
                                </button>
                            </div>
                        </div>
                    </div>
                `;
            });

            feedHTML += `
                    </div>
                </div>
            `;
        }

        feedContainer.innerHTML = feedHTML;

        // Attach event listeners to card clicks
        const cards = feedContainer.querySelectorAll('.feed-card');
        cards.forEach(card => {
            card.addEventListener('click', (e) => {
                // If they clicked on a link inside the card, don't trigger card selection
                if (e.target.tagName === 'A' || e.target.closest('a')) {
                    return;
                }
                
                const updateId = card.getAttribute('data-id');
                selectUpdate(updateId);
            });
        });

        // Quick action select to Tweet
        const shareBtns = feedContainer.querySelectorAll('.action-share');
        shareBtns.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation(); // Stop card click
                const updateId = btn.getAttribute('data-id');
                selectUpdate(updateId);
                
                // Smooth scroll to composer on smaller screens
                if (window.innerWidth <= 1100) {
                    composerActive.scrollIntoView({ behavior: 'smooth' });
                }
            });
        });
    }

    // Select release update
    function selectUpdate(id) {
        state.selectedUpdateId = id;
        state.isCustomized = false; // Reset custom state
        
        // Re-render feed cards to update active styling
        const cards = feedContainer.querySelectorAll('.feed-card');
        cards.forEach(card => {
            if (card.getAttribute('data-id') === id) {
                card.classList.add('selected');
            } else {
                card.classList.remove('selected');
            }
        });

        const selected = state.updates.find(u => u.id === id);
        if (selected) {
            // Display composer active layout
            composerEmpty.style.display = 'none';
            composerActive.style.display = 'flex';
            
            // Generate standard tweet
            generateTweet();
            showToast(`Selected update from ${selected.date}`, 'info');
        }
    }

    // Generate Tweet content based on options
    function generateTweet() {
        if (!state.selectedUpdateId) return;
        
        // If user manually customized it, we only regenerate if they change the selection,
        // or if they click options and we want to refresh it.
        const update = state.updates.find(u => u.id === state.selectedUpdateId);
        if (!update) return;

        const options = {
            includeDate: optDate.checked,
            includeLink: optLink.checked,
            includeTags: optTags.checked,
            tone: optTone.value
        };

        let prefix = '';
        const type = update.type.toUpperCase();
        
        if (options.tone === 'standard') {
            if (type.includes('FEATURE')) prefix = '🚀 BigQuery Feature: ';
            else if (type.includes('BREAKING')) prefix = '⚠️ BigQuery Breaking: ';
            else if (type.includes('ISSUE')) prefix = '🚨 BigQuery Issue: ';
            else if (type.includes('CHANGE')) prefix = '🔄 BigQuery Change: ';
            else if (type.includes('ANNOUNCEMENT')) prefix = '📢 BigQuery Announcement: ';
            else prefix = '💡 BigQuery Update: ';
        } else if (options.tone === 'professional') {
            prefix = `Google Cloud BigQuery Update [${update.type}]: `;
        } else if (options.tone === 'excited') {
            if (type.includes('FEATURE')) prefix = '🔥 NEW BIGQUERY FEATURE ALERT! 🔥 ';
            else if (type.includes('BREAKING')) prefix = '🚨 BREAKING CHANGES IN BIGQUERY! 🚨 ';
            else if (type.includes('ISSUE')) prefix = '⚠️ ATTENTION: BIGQUERY ISSUE DECLARED ⚠️ ';
            else prefix = '⚡ BIGQUERY UPDATE RELEASED! ⚡ ';
        } else if (options.tone === 'emoji') {
            if (type.includes('FEATURE')) prefix = '✨ BigQuery ✨\n🚀 New Feature: ';
            else if (type.includes('BREAKING')) prefix = '💥 BigQuery 💥\n⚠️ Breaking Change: ';
            else prefix = '💡 BigQuery 💡\n📝 Release: ';
        }
        
        let dateStr = '';
        if (options.includeDate) {
            dateStr = `(${update.date})\n`;
        }
        
        let linkStr = '';
        if (options.includeLink) {
            linkStr = `\n\nDetails: ${update.link}`;
        }
        
        let tagsStr = '';
        if (options.includeTags) {
            tagsStr = '\n\n#BigQuery #GoogleCloud #DataEngineering';
        }
        
        // Character Math
        const fixedLength = prefix.length + dateStr.length + linkStr.length + tagsStr.length;
        const maxDescLength = 280 - fixedLength;
        
        let desc = update.text;
        
        // Truncate update text if it exceeds 280 char limit
        if (desc.length > maxDescLength && maxDescLength > 30) {
            desc = desc.substring(0, maxDescLength - 3) + '...';
        }

        let tweetText = '';
        if (options.tone === 'emoji') {
            tweetText = `${prefix}${desc}${linkStr}${tagsStr}`;
        } else {
            tweetText = `${prefix}${dateStr}${desc}${linkStr}${tagsStr}`;
        }

        // Set Textarea and Preview
        tweetTextarea.value = tweetText;
        updatePreviewAndCounter(tweetText);
    }

    // Update Character Counter and Tweet Mock card
    function updatePreviewAndCounter(text) {
        // Handle linebreaks for Mock preview
        tweetPreviewText.textContent = text;
        
        const count = text.length;
        charCounter.textContent = `${count} / 280`;

        // Style counter based on limit
        charCounter.classList.remove('warning', 'danger');
        if (count > 250 && count <= 280) {
            charCounter.classList.add('warning');
        } else if (count > 280) {
            charCounter.classList.add('danger');
        }
    }

    // Copy Tweet to clipboard
    function copyTweet() {
        const text = tweetTextarea.value;
        if (!text) return;
        
        navigator.clipboard.writeText(text)
            .then(() => {
                showToast('Tweet copied to clipboard!', 'success');
            })
            .catch(err => {
                console.error('Failed to copy:', err);
                showToast('Failed to copy text', 'error');
            });
    }

    // Open X Intent
    function shareOnX() {
        const text = tweetTextarea.value;
        if (!text) return;
        
        const count = text.length;
        if (count > 280) {
            showToast('Tweet exceeds 280 characters! Edit it to fit first.', 'error');
            return;
        }

        const shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
        window.open(shareUrl, '_blank', 'width=550,height=420');
        showToast('X (Twitter) share composer opened', 'info');
    }


    // --- Event Listeners ---

    // Refresh Feed
    btnRefresh.addEventListener('click', () => fetchReleases());

    // Search bar input
    searchInput.addEventListener('input', () => {
        state.filters.search = searchInput.value;
        
        // Show/hide clear search button
        if (searchInput.value) {
            searchClearBtn.style.display = 'block';
        } else {
            searchClearBtn.style.display = 'none';
        }
        
        applyFilters();
    });

    // Clear search
    searchClearBtn.addEventListener('click', () => {
        searchInput.value = '';
        state.filters.search = '';
        searchClearBtn.style.display = 'none';
        applyFilters();
        searchInput.focus();
    });

    // Filter Tabs
    filterTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            filterTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            
            state.filters.type = tab.getAttribute('data-filter');
            applyFilters();
        });
    });

    // Clear all filters
    btnClearFilters.addEventListener('click', () => {
        searchInput.value = '';
        state.filters.search = '';
        searchClearBtn.style.display = 'none';
        
        state.filters.type = 'all';
        filterTabs.forEach(t => {
            if (t.getAttribute('data-filter') === 'all') t.classList.add('active');
            else t.classList.remove('active');
        });
        
        applyFilters();
    });

    // Interactive Stats Cards clicks (filter by type shortcut)
    statFeatures.addEventListener('click', () => {
        filterTabs.forEach(t => {
            if (t.getAttribute('data-filter') === 'Feature') t.classList.add('active');
            else t.classList.remove('active');
        });
        state.filters.type = 'Feature';
        applyFilters();
        showToast('Filtering for Features', 'info');
    });

    statIssues.addEventListener('click', () => {
        // Filter by Breaking or Issue (we can filter for Issue, or just Breaking. Let's do Breaking)
        filterTabs.forEach(t => {
            if (t.getAttribute('data-filter') === 'Breaking') t.classList.add('active');
            else t.classList.remove('active');
        });
        state.filters.type = 'Breaking';
        applyFilters();
        showToast('Filtering for Breaking Changes', 'info');
    });

    statOther.addEventListener('click', () => {
        filterTabs.forEach(t => {
            if (t.getAttribute('data-filter') === 'Change') t.classList.add('active');
            else t.classList.remove('active');
        });
        state.filters.type = 'Change';
        applyFilters();
        showToast('Filtering for Changes', 'info');
    });

    statAll.addEventListener('click', () => {
        filterTabs.forEach(t => {
            if (t.getAttribute('data-filter') === 'all') t.classList.add('active');
            else t.classList.remove('active');
        });
        state.filters.type = 'all';
        applyFilters();
        showToast('Showing all updates', 'info');
    });

    // Composer Options changes
    optDate.addEventListener('change', () => { if (!state.isCustomized) generateTweet(); });
    optLink.addEventListener('change', () => { if (!state.isCustomized) generateTweet(); });
    optTags.addEventListener('change', () => { if (!state.isCustomized) generateTweet(); });
    optTone.addEventListener('change', () => { if (!state.isCustomized) generateTweet(); });

    // Handle manual textarea typing
    tweetTextarea.addEventListener('input', () => {
        state.isCustomized = true;
        updatePreviewAndCounter(tweetTextarea.value);
    });

    // Share & Copy Actions
    btnCopyTweet.addEventListener('click', copyTweet);
    btnShareTweet.addEventListener('click', shareOnX);


    // --- Initial Load ---
    fetchReleases();
});
