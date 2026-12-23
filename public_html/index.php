<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#1c1b27"><title>PAYA</title>
<meta name="application-name" content="PAYA">
<meta name="apple-mobile-web-app-title" content="PAYA">
<link rel="icon" href="assets/images/paya-icon-v2-192.png" sizes="192x192" type="image/png">
<link rel="apple-touch-icon" href="assets/images/paya-icon-v2-192.png">
<link rel="manifest" href="manifest.webmanifest?v=<?= filemtime(__DIR__.'/manifest.webmanifest') ?>">
<script>
for (const name of ['sessionStorage', 'localStorage']) {
 try {
  if (window[name].getItem('t')) {
   document.documentElement.dataset.restoringSession = '';
   break;
  }
 } catch {}
}
</script>
<link rel="stylesheet" href="assets/css/app.css?v=<?= filemtime(__DIR__.'/assets/css/app.css') ?>">
</head>
<body>
<section id="session-restore" aria-labelledby="session-status">
 <p id="session-status" role="status">Opening PAYA…</p>
 <button class="auth-submit" id="session-retry" type="button" hidden>Try again</button>
</section>
<section id="auth" aria-labelledby="auth-title">
 <div class="auth-content">
  <img class="auth-mark" src="assets/images/paya-icon-v2-192.png" width="96" height="96" alt="">
  <h1 id="auth-title">Sign in to PAYA</h1>
  <p id="auth-description">Enter your phone number and password.</p>
  <form id="auth-form" method="post">
   <label class="auth-field" for="u"><span>Phone number</span><input id="u" name="phone" type="tel" autocomplete="username" placeholder="09123456789" required></label>
   <label class="auth-field" for="p"><span>Password</span><input id="p" name="password" type="password" autocomplete="current-password" minlength="6" required></label>
   <label class="auth-remember"><input id="auth-remember" type="checkbox" checked> Keep me signed in</label>
   <p id="err" role="alert"></p>
   <button class="auth-submit" id="login" type="submit">Sign in</button>
   <button class="auth-switch" type="button" id="reg">Create an account</button>
  </form>
 </div>
</section>
<div id="app" hidden>
 <aside id="side">
  <div class="mobile-brand">
   <div class="mobile-wordmark"><img src="assets/images/paya-icon-v2-192.png" width="36" height="36" alt=""><strong>PAYA</strong></div>
   <button type="button" class="ic" id="mobile-menu" data-i="more" aria-label="Open menu" aria-haspopup="menu" aria-controls="menu" aria-expanded="false"></button>
   <div id="chat-bulk-bar" role="group" aria-label="Selected chat actions" hidden>
    <button type="button" class="ic" id="chat-bulk-close" data-i="close" aria-label="Clear selection"></button>
    <span id="chat-bulk-count" role="status" aria-live="polite"></span>
    <button type="button" class="ic" id="chat-bulk-mute" data-i="mute" aria-label="Mute selected chats"></button>
    <button type="button" class="ic" id="chat-bulk-pin" data-i="pin" aria-label="Pin selected chats"></button>
    <button type="button" class="ic" id="chat-bulk-archive" data-i="archive" aria-label="Archive selected chats"></button>
    <button type="button" class="ic" id="chat-bulk-remove" data-i="trash" aria-label="Remove selected chats"></button>
   </div>
  </div>
  <div class="top">
   <button type="button" class="ic" id="hb" data-i="menu" aria-label="Open menu"></button>
   <div class="sbox"><span data-i="search" aria-hidden="true"></span><input id="q" type="search" placeholder="Search chats" aria-label="Search chats and users" autocomplete="off" enterkeyhint="search"></div>
   <button type="button" class="ic" id="mobile-filters" data-i="filter" aria-label="Filter chats" aria-expanded="false" aria-controls="chat-filters"></button>
  </div>
  <nav class="tabs" id="chat-filters" aria-label="Chat filters"><button class="tab on" data-tab="all">All <i id="cnt" hidden></i></button><button class="tab" data-tab="unread">Unread</button><button class="tab" data-tab="private">Private</button><button class="tab" data-tab="groups">Groups</button><button class="tab" data-tab="channels">Channels</button></nav>
  <div id="photo-prompt" class="photo-prompt" hidden>
   <button type="button" id="setup-photo"><span class="photo-prompt-icon" data-i="camera"></span><span><b>Add a profile photo</b><small>Help your contacts recognize you</small></span></button>
   <button type="button" class="ic" id="dismiss-photo" data-i="close" aria-label="Dismiss profile photo suggestion"></button>
  </div>
  <button id="archive-row" class="archive-row" hidden><span class="av archive-av" data-i="archive"></span><span><b>Archived Chats</b><span id="archive-count" class="muted"></span></span><span data-i="chevron"></span></button>
  <div id="list" aria-label="Chats" role="group" tabindex="-1"></div>
  <button type="button" id="fab" data-i="new-chat" aria-label="New conversation"></button>
 </aside>
 <main id="chat">
  <div id="welcome"><div class="welcome-icon"><img src="assets/images/paya-icon-v2-512.png" width="106" height="106" alt=""></div><h2>PAYA</h2><p>Choose a chat or start a new conversation.</p></div>
  <header id="chead" hidden><button class="ic back" id="back" data-i="back" aria-label="Back to chats"></button><button id="chat-title" aria-label="Chat information"><span id="pav" class="av s"></span><span><b id="pname"></b><span id="psub" class="sub"></span></span></button><button class="ic" id="chat-search" data-i="search" aria-label="Search in chat"></button><button class="ic" id="more" data-i="more" aria-label="Chat menu" aria-haspopup="menu" aria-controls="menu" aria-expanded="false"></button></header>
  <section id="searchbar" hidden><input id="message-query" placeholder="Search messages" aria-label="Search messages"><span id="search-count"></span><button class="ic" id="search-prev" data-i="up" aria-label="Previous result"></button><button class="ic" id="search-next" data-i="down" aria-label="Next result"></button><button class="ic" id="search-close" data-i="close" aria-label="Close search"></button></section>
  <div id="pinned-message" hidden>
   <button id="pinned-preview" type="button" aria-label="Go to pinned message" aria-describedby="pinned-text"><b>Pinned message</b><span id="pinned-text" dir="auto"></span></button>
   <button id="unpin-message" type="button" class="ic" data-i="unpin" aria-label="Unpin message" title="Unpin message"></button>
  </div>
  <div id="msgs" role="log" aria-label="Messages"><div id="message-history"></div></div>
  <button id="jump" class="ic floating" data-i="down" aria-label="Jump to latest message" hidden></button>
  <button id="attention-jump" type="button" class="ic floating" aria-label="Unread mentions and replies" hidden><span data-i="at"></span><span id="attention-count" aria-hidden="true"></span></button>
  <form id="f" hidden>
   <div id="mention-list" role="listbox" aria-label="Mention suggestions" hidden></div>
   <div class="composer-main" id="text-composer"><div id="reply-reveal" inert><div><div id="reply-bar" hidden><span data-i="reply"></span><div><b id="reply-label"></b><span id="reply-text"></span></div></div></div></div><div class="pill"><button type="button" class="ic" id="emoji" data-i="emoji" aria-label="Emoji" aria-controls="emoji-panel" aria-expanded="false"></button><textarea id="t" rows="1" placeholder="Message" dir="auto" enterkeyhint="send" aria-label="Message" aria-autocomplete="list" aria-controls="mention-list" maxlength="4000"></textarea><button type="button" class="ic" id="attach" data-i="attach" aria-label="Attach file"></button></div></div>
   <div id="recording" hidden>
    <div class="record-clock"><span class="record-dot" aria-hidden="true"></span><b id="record-time">0:00</b><span id="record-lock-mark" data-i="lock" hidden></span></div>
    <button type="button" id="record-cancel" class="record-cancel" aria-label="Cancel voice recording"><span id="record-hint">Slide left to cancel</span></button>
    <span id="record-state" class="visually-hidden" role="status"></span>
   </div>
   <span id="record-lock-cue" hidden aria-hidden="true"><span data-i="up"></span><span data-i="lock"></span></span>
   <div class="composer-actions">
    <button type="button" class="ic" id="reply-cancel" data-i="close" aria-label="Cancel reply or edit" hidden></button>
    <button type="submit" id="go" aria-label="Record voice message"></button>
   </div>
  </form>
  <div id="selection-bar" role="toolbar" aria-label="Selected messages" hidden>
   <button class="ic" id="select-close" data-i="close" aria-label="Cancel selection"></button>
   <b id="selection-count" aria-live="polite"></b>
   <div class="selection-actions">
    <button class="ic" id="select-copy" data-i="copy" aria-label="Copy selected messages"></button>
    <button class="ic" id="select-forward" data-i="forward" aria-label="Forward selected messages"></button>
    <button class="ic" id="select-delete" data-i="trash" aria-label="Delete selected messages"></button>
   </div>
  </div>
  <div id="blocked-bar" hidden></div>
  <div id="voice-send-status" class="voice-send-status" hidden>
   <span id="voice-send-label" role="status"></span>
   <button type="button" class="text-btn" id="voice-retry" hidden>Retry</button>
   <button type="button" class="ic" id="voice-dismiss" data-i="close" aria-label="Discard unsent voice message" hidden></button>
  </div>
  <section id="emoji-panel" hidden></section>
 </main>
 <aside id="details" hidden><header><button id="details-back" class="ic" data-i="back" aria-label="Close panel"></button><h2 id="details-title"></h2><button type="submit" class="text-btn" id="account-save" form="account-form" hidden>Save</button><button type="button" class="ic" id="details-search" data-i="search" aria-label="Search settings" aria-expanded="false" aria-controls="settings-search-bar" hidden></button><button id="details-edit" class="ic" data-i="edit" aria-label="Edit profile" hidden></button><button type="button" class="ic" id="details-more" data-i="more" aria-label="Profile actions" hidden></button></header><div id="details-body"></div></aside>
 <nav id="mobile-nav" aria-label="Main navigation">
  <button type="button" data-mobile-destination="chats" aria-current="page"><span class="dock-icon" data-i="chats"></span><span>Chats</span><span id="mobile-unread" class="dock-badge" hidden></span></button>
  <button type="button" data-mobile-destination="contacts"><span class="dock-icon" data-i="group"></span><span>Contacts</span></button>
  <button type="button" data-mobile-destination="settings"><span class="dock-icon" data-i="settings"></span><span>Settings</span></button>
  <button type="button" data-mobile-destination="profile"><span class="dock-icon" id="dock-profile-icon" data-i="user"></span><span>Profile</span></button>
 </nav>
</div>
<div id="menu" role="menu" hidden></div><div id="menu-shade" hidden></div>
<dialog id="dialog" aria-labelledby="dialog-title"><header><h2 id="dialog-title"></h2><button type="button" class="ic" id="dialog-close" data-i="close" aria-label="Close dialog"></button></header><div id="dialog-body"></div><footer id="dialog-actions"></footer></dialog>
<div id="toast" role="status" hidden></div>
<input id="upload-file" type="file" hidden><input id="avatar-file" type="file" accept="image/jpeg,image/png,image/webp" hidden>
<script>window.API_URL='api/';</script>
<script src="assets/js/icons.js?v=<?= filemtime(__DIR__.'/assets/js/icons.js') ?>"></script>
<script src="assets/js/voice.js?v=<?= filemtime(__DIR__.'/assets/js/voice.js') ?>"></script>
<script src="assets/js/groups.js?v=<?= filemtime(__DIR__.'/assets/js/groups.js') ?>"></script>
<script src="assets/js/device.js?v=<?= filemtime(__DIR__ . '/assets/js/device.js') ?>"></script>
<script src="assets/js/app.js?v=<?= filemtime(__DIR__.'/assets/js/app.js') ?>"></script>
</body></html>
