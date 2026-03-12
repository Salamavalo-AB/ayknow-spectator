// Ayknow Spectator — connects to Firebase and renders public game state
// This file reads only from games/{gameId}/public — never accesses private data

(function () {
  'use strict';

  // DOM elements
  var headingEl = document.getElementById('heading');
  var statusEl = document.getElementById('status');
  var contentEl = document.getElementById('content');

  // Module-level timer interval ID
  var timerIntervalId = null;

  // Parse gameId from URL query parameter
  var params = new URLSearchParams(window.location.search);
  var gameId = params.get('gameId');

  if (!gameId) {
    statusEl.textContent = 'No game found. Please scan the QR code again.';
    statusEl.classList.add('error');
    return;
  }

  // Initialize Firebase
  if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
  }

  var db = firebase.database();

  // Anonymous auth for Firebase connection (read-only)
  firebase
    .auth()
    .signInAnonymously()
    .then(function () {
      console.log('[spectator] Authenticated anonymously');
      statusEl.textContent = 'Waiting for game...';
      startListening();
    })
    .catch(function (err) {
      console.error('[spectator] Auth failed:', err);
      statusEl.textContent = 'Connection failed. Please reload.';
      statusEl.classList.add('error');
    });

  function startListening() {
    var gameRef = db.ref('games/' + gameId + '/public');
    gameRef.on('value', function (snapshot) {
      var data = snapshot.val();
      if (!data) {
        statusEl.textContent = 'Waiting for game...';
        contentEl.innerHTML = '';
        return;
      }
      render(data);
    });
  }

  // ---------------------------------------------------------------------------
  // Main render — dispatches to state-specific render functions
  // ---------------------------------------------------------------------------
  function render(data) {
    // Clear any running timer when state changes
    clearTimer();

    if (data.status === 'lobby') {
      renderLobby(data);
      return;
    }

    if (data.status === 'finished') {
      renderFinished(data);
      return;
    }

    if (data.status === 'playing') {
      var roundIndex = data.currentRound ? data.currentRound - 1 : null;
      var round =
        roundIndex !== null && data.rounds
          ? data.rounds[roundIndex.toString()]
          : null;

      if (!round) {
        headingEl.textContent = 'Ayknow';
        statusEl.textContent = 'Starting round...';
        contentEl.innerHTML = '';
        return;
      }

      if (round.status === 'listening') {
        renderListening(data, roundIndex);
        return;
      }

      if (round.status === 'scoring') {
        renderScoring(data);
        return;
      }

      if (round.status === 'revealed') {
        renderRevealed(data, roundIndex);
        return;
      }

      // Fallback for unknown round status
      headingEl.textContent = 'Ayknow';
      statusEl.textContent = 'Round ' + data.currentRound;
      contentEl.innerHTML = '';
      return;
    }

    // Fallback for unknown game status
    headingEl.textContent = 'Ayknow';
    statusEl.textContent = '';
    contentEl.innerHTML = '';
  }

  // ---------------------------------------------------------------------------
  // State renderers
  // ---------------------------------------------------------------------------

  function renderLobby(data) {
    headingEl.textContent = 'Ayknow';
    statusEl.textContent = 'Waiting for players...';
    renderPlayerList(data.players);
  }

  function renderListening(data, roundIndex) {
    var roundNumber = roundIndex + 1;
    headingEl.textContent = 'Round ' + roundNumber;
    statusEl.textContent = 'Listening...';

    // FR28: Do NOT show song title, artist, or any player guesses
    var round = data.rounds[roundIndex.toString()];
    var startedAt = round.startedAt;

    contentEl.innerHTML = '<div class="timer" id="timer">0:00</div>';

    // Start count-up timer
    var timerEl = document.getElementById('timer');
    updateTimer(timerEl, startedAt);
    timerIntervalId = setInterval(function () {
      updateTimer(timerEl, startedAt);
    }, 1000);
  }

  function renderScoring(data) {
    headingEl.textContent = 'Ayknow';
    statusEl.textContent = 'Scoring in progress...';
    // FR28: Do NOT display any guess data or the correct answer
    contentEl.innerHTML = '';
  }

  function renderRevealed(data, roundIndex) {
    var roundNumber = roundIndex + 1;
    var round = data.rounds[roundIndex.toString()];
    var reveal = round.reveal;

    headingEl.textContent = 'Round ' + roundNumber;
    statusEl.textContent = 'Answer Revealed';

    var html = '';

    // Show correct answer
    if (reveal) {
      var title = reveal.title ? escapeHtml(reveal.title) : 'Unknown';
      var artist = reveal.artist ? escapeHtml(reveal.artist) : 'Unknown';
      html += '<div class="answer-reveal">';
      html += '<div class="answer-title">' + title + '</div>';
      html += '<div class="answer-artist">' + artist + '</div>';
      html += '</div>';

      // Show correct players
      var correctNames = getCorrectPlayerNames(
        reveal.correctPlayerIds,
        data.players
      );
      if (correctNames.length > 0) {
        html += '<div class="correct-players">';
        html += '<div class="correct-players-label">Correct!</div>';
        html += '<div class="correct-players-names">';
        html += correctNames.map(function (n) { return escapeHtml(n); }).join(', ');
        html += '</div>';
        html += '</div>';
      } else {
        html += '<div class="correct-players">';
        html += '<div class="correct-players-label">Nobody got it!</div>';
        html += '</div>';
      }
    }

    // Show leaderboard
    html += renderLeaderboard(data.players);

    contentEl.innerHTML = html;
  }

  function renderFinished(data) {
    headingEl.textContent = 'Game Over';
    statusEl.textContent = '';
    contentEl.innerHTML =
      '<div class="game-over">' + renderLeaderboard(data.players) + '</div>';
  }

  // ---------------------------------------------------------------------------
  // Shared helpers
  // ---------------------------------------------------------------------------

  function renderLeaderboard(players) {
    if (!players) {
      return '<p>No players</p>';
    }

    // Convert to array and sort: score desc, then name alpha asc
    var entries = Object.keys(players).map(function (uid) {
      return {
        name: players[uid].name || 'Unknown',
        score: players[uid].score || 0,
      };
    });

    entries.sort(function (a, b) {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.name.localeCompare(b.name);
    });

    var html = '<div class="leaderboard">';
    html += '<div class="leaderboard-title">Leaderboard</div>';
    html += '<ol class="leaderboard-list">';
    entries.forEach(function (entry, i) {
      var classes = 'leaderboard-entry';
      if (i === 0) {
        classes += ' winner';
      }
      html +=
        '<li class="' +
        classes +
        '">' +
        '<span class="leaderboard-rank">' + (i + 1) + '</span>' +
        '<span class="leaderboard-name">' +
        escapeHtml(entry.name) +
        '</span>' +
        '<span class="leaderboard-score">' +
        entry.score +
        '</span>' +
        '</li>';
    });
    html += '</ol>';
    html += '</div>';
    return html;
  }

  function getCorrectPlayerNames(correctPlayerIds, players) {
    if (!correctPlayerIds || !players) {
      return [];
    }
    return Object.keys(correctPlayerIds)
      .map(function (uid) {
        return players[uid] ? players[uid].name : null;
      })
      .filter(Boolean);
  }

  function renderPlayerList(players) {
    if (!players) {
      contentEl.innerHTML = '<p>No players yet</p>';
      return;
    }
    var names = Object.values(players).map(function (p) {
      return p.name;
    });
    var html = '<ul class="player-list">';
    names.forEach(function (name) {
      html += '<li>' + escapeHtml(name) + '</li>';
    });
    html += '</ul>';
    contentEl.innerHTML = html;
  }

  // ---------------------------------------------------------------------------
  // Timer
  // ---------------------------------------------------------------------------

  function updateTimer(timerEl, startedAt) {
    var elapsed = Math.floor((Date.now() - startedAt) / 1000);
    if (elapsed < 0) {
      elapsed = 0;
    }
    var minutes = Math.floor(elapsed / 60);
    var seconds = String(elapsed % 60).padStart(2, '0');
    timerEl.textContent = minutes + ':' + seconds;
  }

  function clearTimer() {
    if (timerIntervalId !== null) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
  }

  // ---------------------------------------------------------------------------
  // Security helper
  // ---------------------------------------------------------------------------

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
  }
})();
