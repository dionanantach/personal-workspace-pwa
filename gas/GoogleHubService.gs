/**
 * GoogleHubService.gs
 * Read-only integration with the owner's Google Calendar and Gmail Inbox.
 * Wraps each integration independently so partial authorization never breaks core Workspace data.
 */

/**
 * Fetches upcoming Calendar events and unread/important Gmail threads.
 * @param {number} days Number of upcoming days for Calendar events.
 * @return {Object}
 */
function getGoogleHubDigest_(days) {
  return {
    calendar: fetchCalendarDigest_(days || 7),
    gmail: fetchGmailDigest_(10)
  };
}

/**
 * Reads upcoming events from the user's primary calendar.
 * @param {number} days
 * @return {Object}
 */
function fetchCalendarDigest_(days) {
  try {
    var cal = CalendarApp.getDefaultCalendar();
    var now = new Date();
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    var end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
    var events = cal.getEvents(start, end);

    var items = [];
    for (var i = 0; i < Math.min(events.length, 30); i++) {
      var ev = events[i];
      items.push({
        id: ev.getId(),
        title: ev.getTitle() || '(No title)',
        start: ev.getStartTime().toISOString(),
        end: ev.getEndTime().toISOString(),
        isAllDay: ev.isAllDayEvent(),
        location: ev.getLocation() || '',
        description: truncateText_(ev.getDescription() || '', 180)
      });
    }

    return {
      ok: true,
      calendarName: cal.getName(),
      events: items
    };
  } catch (err) {
    return {
      ok: false,
      error: err && err.message ? err.message : String(err),
      events: []
    };
  }
}

/**
 * Reads recent unread & primary Gmail threads (read-only digest).
 * @param {number} limit
 * @return {Object}
 */
function fetchGmailDigest_(limit) {
  try {
    var maxThreads = limit || 10;
    var unreadCount = GmailApp.getInboxUnreadCount();
    var threads = GmailApp.search('in:inbox', 0, maxThreads);

    var items = [];
    for (var i = 0; i < threads.length; i++) {
      var thread = threads[i];
      var messages = thread.getMessages();
      var latest = messages[messages.length - 1];
      if (!latest) continue;

      items.push({
        id: thread.getId(),
        subject: thread.getFirstMessageSubject() || '(No Subject)',
        from: latest.getFrom(),
        date: latest.getDate().toISOString(),
        isUnread: thread.isUnread(),
        isImportant: thread.isImportant(),
        snippet: truncateText_(latest.getPlainBody() || '', 160),
        messageCount: messages.length,
        gmailUrl: 'https://mail.google.com/mail/u/0/#inbox/' + thread.getId()
      });
    }

    return {
      ok: true,
      unreadCount: unreadCount,
      threads: items
    };
  } catch (err) {
    return {
      ok: false,
      error: err && err.message ? err.message : String(err),
      unreadCount: 0,
      threads: []
    };
  }
}

/**
 * Strips excessive whitespace and truncates text cleanly.
 * @param {string} text
 * @param {number} maxLen
 * @return {string}
 */
function truncateText_(text, maxLen) {
  var clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen - 1) + '…';
}
