/**
 * Trello API Client with Rate Limiting
 * 
 * Features:
 * - Rate limiter (10 req/s per Trello limits)
 * - Retry with exponential backoff
 * - Webhook registration/management
 * - Card CRUD operations
 */

const crypto = require('crypto');

// Rate limiter using token bucket algorithm
class TrelloRateLimiter {
  constructor(rateLimit = 10, interval = 1000) {
    this.tokens = rateLimit;
    this.maxTokens = rateLimit;
    this.interval = interval;
    this.queue = [];
    this.lastRefill = Date.now();
    
    // Refill tokens every interval
    setInterval(() => this.refill(), interval);
  }
  
  refill() {
    this.tokens = this.maxTokens;
    this.processQueue();
  }
  
  async acquire() {
    if (this.tokens > 0) {
      this.tokens--;
      return true;
    }
    
    return new Promise((resolve) => {
      this.queue.push(resolve);
    });
  }
  
  processQueue() {
    while (this.queue.length > 0 && this.tokens > 0) {
      this.tokens--;
      const resolve = this.queue.shift();
      resolve(true);
    }
  }
  
  get queueSize() {
    return this.queue.length;
  }
}

// Trello API Client
class TrelloClient {
  constructor(config = {}) {
    this.apiKey = config.apiKey || process.env.TRELLO_API_KEY || '';
    this.apiToken = config.apiToken || process.env.TRELLO_API_TOKEN || '';
    this.webhookSecret = config.webhookSecret || process.env.TRELLO_WEBHOOK_SECRET || '';
    this.baseUrl = 'https://api.trello.com/1';
    this.rateLimiter = new TrelloRateLimiter(10, 1000);
    this.timeout = config.timeout || 30000;
  }
  
  /**
   * Check if Trello is configured
   */
  isConfigured() {
    return !!(this.apiKey && this.apiToken);
  }
  
  /**
   * Make authenticated API request
   */
  async request(method, path, params = {}, body = null) {
    await this.rateLimiter.acquire();
    
    const url = new URL(`${this.baseUrl}${path}`);
    url.searchParams.set('key', this.apiKey);
    url.searchParams.set('token', this.apiToken);
    
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }
    
    const options = {
      method,
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      },
      signal: AbortSignal.timeout(this.timeout)
    };
    
    if (body && ['POST', 'PUT', 'PATCH'].includes(method)) {
      options.body = JSON.stringify(body);
    }
    
    const startTime = Date.now();
    let lastError = null;
    
    // Retry logic (up to 3 attempts)
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const response = await fetch(url.toString(), options);
        const duration = Date.now() - startTime;
        
        if (!response.ok) {
          const errorText = await response.text();
          
          // Rate limited - wait and retry
          if (response.status === 429) {
            const retryAfter = parseInt(response.headers.get('Retry-After') || '1') * 1000;
            await new Promise(r => setTimeout(r, retryAfter));
            continue;
          }
          
          throw new Error(`Trello API error: ${response.status} - ${errorText}`);
        }
        
        const data = await response.json();
        
        // Log successful request
        console.log(`[Trello] ${method} ${path} - ${duration}ms`);
        
        return { success: true, data, duration };
      } catch (error) {
        lastError = error;
        
        // Network errors - exponential backoff retry
        if (error.name === 'AbortError' || error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT') {
          const backoff = Math.min(1000 * Math.pow(2, attempt), 10000);
          console.warn(`[Trello] Request failed (attempt ${attempt}), retrying in ${backoff}ms: ${error.message}`);
          await new Promise(r => setTimeout(r, backoff));
          continue;
        }
        
        // Non-retryable errors
        throw error;
      }
    }
    
    throw lastError || new Error('Trello API request failed after 3 attempts');
  }
  
  // ================== Board Operations ==================
  
  async getBoard(boardId) {
    return this.request('GET', `/boards/${boardId}`);
  }
  
  async getBoards() {
    return this.request('GET', '/members/me/boards');
  }
  
  async getLists(boardId) {
    return this.request('GET', `/boards/${boardId}/lists`);
  }
  
  async getLabels(boardId) {
    return this.request('GET', `/boards/${boardId}/labels`);
  }
  
  // ================== Card Operations ==================
  
  async getCard(cardId) {
    return this.request('GET', `/cards/${cardId}`);
  }
  
  async createCard(options) {
    /**
     * options: {
     *   name: string,
     *   desc: string,
     *   idList: string,
     *   idLabels: string[],
     *   due: string (ISO date),
     *   idMembers: string[],
     *   pos: 'top' | 'bottom' | number
     * }
     */
    return this.request('POST', '/cards', {}, options);
  }
  
  async updateCard(cardId, options) {
    return this.request('PUT', `/cards/${cardId}`, {}, options);
  }
  
  async deleteCard(cardId) {
    return this.request('DELETE', `/cards/${cardId}`);
  }
  
  async moveCardToList(cardId, listId) {
    return this.request('PUT', `/cards/${cardId}`, { idList: listId });
  }
  
  async addLabelToCard(cardId, labelId) {
    return this.request('POST', `/cards/${cardId}/idLabels`, { value: labelId });
  }
  
  async addMemberToCard(cardId, memberId) {
    return this.request('POST', `/cards/${cardId}/idMembers`, { value: memberId });
  }
  
  async removeMemberFromCard(cardId, memberId) {
    return this.request('DELETE', `/cards/${cardId}/idMembers/${memberId}`);
  }
  
  async addComment(cardId, text) {
    return this.request('POST', `/cards/${cardId}/actions/comments`, {}, { text });
  }
  
  // ================== Webhook Operations ==================
  
  async createWebhook(boardId, callbackUrl, description = '') {
    return this.request('POST', '/webhooks', {}, {
      idModel: boardId,
      callbackURL: callbackUrl,
      description: description || `OpsPlatform sync for board ${boardId}`,
      active: true
    });
  }
  
  async getWebhook(webhookId) {
    return this.request('GET', `/webhooks/${webhookId}`);
  }
  
  async listWebhooks() {
    return this.request('GET', '/tokens/tokens/webhooks');
  }
  
  async deleteWebhook(webhookId) {
    return this.request('DELETE', `/webhooks/${webhookId}`);
  }
  
  // ================== Checklist Operations ==================
  
  /**
   * Create a checklist on a card
   * @param {string} cardId - Trello card ID
   * @param {string} name - Checklist name
   * @returns {Promise<{success: boolean, data: object}>}
   */
  async createChecklist(cardId, name) {
    return this.request('POST', `/cards/${cardId}/checklists`, {}, { name });
  }
  
  /**
   * Get all checklists on a card
   * @param {string} cardId - Trello card ID
   * @returns {Promise<{success: boolean, data: array}>}
   */
  async getCardChecklists(cardId) {
    return this.request('GET', `/cards/${cardId}/checklists`);
  }
  
  /**
   * Add an item to a checklist
   * @param {string} checklistId - Trello checklist ID
   * @param {string} text - Item text
   * @param {string|number} pos - Position ('top', 'bottom', or numeric)
   * @returns {Promise<{success: boolean, data: object}>}
   */
  async addCheckItem(checklistId, text, pos = 'bottom') {
    return this.request('POST', `/checklists/${checklistId}/checkItems`, {}, { name: text, pos });
  }
  
  /**
   * Update a checklist item (e.g., toggle completion)
   * @param {string} checkItemId - Trello checkitem ID
   * @param {string} state - 'complete' or 'incomplete'
   * @param {string} checklistId - Parent checklist ID (required for Trello API)
   * @returns {Promise<{success: boolean, data: object}>}
   */
  async updateCheckItem(checkItemId, state, checklistId) {
    return this.request('PUT', `/checklists/${checklistId}/checkItems/${checkItemId}`, {}, { state });
  }
  
  /**
   * Delete a checklist item
   * @param {string} checkItemId - Trello checkitem ID
   * @param {string} checklistId - Parent checklist ID
   * @returns {Promise<{success: boolean}>}
   */
  async deleteCheckItem(checkItemId, checklistId) {
    return this.request('DELETE', `/checklists/${checklistId}/checkItems/${checkItemId}`);
  }
  
  /**
   * Delete a entire checklist
   * @param {string} checklistId - Trello checklist ID
   * @returns {Promise<{success: boolean}>}
   */
  async deleteChecklist(checklistId) {
    return this.request('DELETE', `/checklists/${checklistId}`);
  }

  // ================== Utility Methods ==================
  
  /**
   * Find card by name prefix (e.g., "[WO-20260421-0001]")
   */
  async findCardByName(boardId, namePrefix) {
    const result = await this.request('GET', `/boards/${boardId}/cards`, {
      fields: 'id,name,closed'
    });
    
    if (!result.success) return null;
    
    const card = result.data.find(c => c.name.startsWith(namePrefix) && !c.closed);
    return card || null;
  }
  
  /**
   * Verify webhook signature
   */
  verifyWebhookSignature(payload, signature) {
    if (!this.webhookSecret) return true; // Skip if no secret configured
    
    const expectedSignature = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(JSON.stringify(payload))
      .digest('base64');
    
    return signature === expectedSignature;
  }
  
  /**
   * Health check
   */
  async healthCheck() {
    try {
      const result = await this.request('GET', '/members/me', { fields: 'id,username' });
      return {
        healthy: result.success,
        user: result.data?.username || 'unknown'
      };
    } catch (error) {
      return {
        healthy: false,
        error: error.message
      };
    }
  }
  
  /**
   * Get rate limiter stats
   */
  getRateLimiterStats() {
    return {
      tokens: this.rateLimiter.tokens,
      maxTokens: this.rateLimiter.maxTokens,
      queueSize: this.rateLimiter.queueSize
    };
  }
}

// Singleton instance
let clientInstance = null;

function getTrelloClient(config) {
  if (!clientInstance) {
    clientInstance = new TrelloClient(config);
  }
  return clientInstance;
}

module.exports = {
  TrelloClient,
  TrelloRateLimiter,
  getTrelloClient
};
