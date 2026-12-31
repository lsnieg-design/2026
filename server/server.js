require('dotenv').config();

//Import dependencies
const path = require('path');
const http = require('http');
const express = require('express');
const socketIO = require('socket.io');

//Import classes
const {LiveGames} = require('./utils/liveGames');
const {Players} = require('./utils/players');

const publicPath = path.join(__dirname, '../public');
var app = express();
var server = http.createServer(app);
var io = socketIO(server);
var games = new LiveGames();
var players = new Players();

//Single fixed game pin (party has one quiz, no need for a random one per host) and a
//secret required to host, so a stranger who finds the pin can't start/reset the game.
var GAME_PIN = (process.env.GAME_PIN || 'felizcumple').trim().toLowerCase();
var HOST_CODE = process.env.HOST_CODE || 'juguemos';

// The quiz is bundled with the project so no external question database is required.
const QUIZ = require('./questions.json');

app.use(express.static(publicPath));

// Last-resort safety net: an uncaught exception inside a socket event handler would
// otherwise crash this whole process and disconnect every player in every game at once.
// The individual handlers below guard against the cases we know about (stale/missing
// player or game lookups) -- this just makes sure a bug we didn't anticipate logs and
// gets skipped instead of taking the party down.
process.on('uncaughtException', (err) => {
    console.error('Uncaught exception (server kept running):', err);
});

function buildLeaderboard(hostId) {
    var playersInGame = players.getPlayers(hostId);
    var ranked = playersInGame
        .slice()
        .sort((a, b) => b.gameData.score - a.gameData.score)
        .slice(0, 5);
    return ranked.map((p) => ({name: p.name, score: Math.round(p.gameData.score)}));
}

var LEADERBOARD_QUESTIONS = [4, 8, 12, 15]; //full standings shown after these questions; anonymized facts otherwise

function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

function initial(name) {
    return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

//Anonymized (first-initial-only) highlights generated from this round's results --
//streaks, rank changes -- with an aggregate stat as a guaranteed filler. Never reveals
//who's in what place; that's reserved for the full leaderboard reveal questions.
function generateFacts(playersInGame, ranked, questionNumber) {
    var candidates = [];

    //A "consecutive" streak fact is meaningless before question 2 -- there's no prior
    //question to have been consecutive with. Guards against ever showing a stale/carried
    //-over streak value (e.g. leftover player state from a previous playthrough) as if it
    //were real, regardless of how that stale value got there.
    var canShowStreaks = questionNumber > 1;

    var maxWrongStreak = canShowStreaks ? playersInGame.reduce((max, p) => Math.max(max, p.gameData.wrongStreak || 0), 0) : 0;
    if (maxWrongStreak >= 2) {
        var worst = pickRandom(playersInGame.filter((p) => (p.gameData.wrongStreak || 0) === maxWrongStreak));
        candidates.push(`Alguien que su nombre empieza con "${initial(worst.name)}" contestó mal por ${maxWrongStreak}ª vez consecutiva 😬`);
    }

    var maxCorrectStreak = canShowStreaks ? playersInGame.reduce((max, p) => Math.max(max, p.gameData.correctStreak || 0), 0) : 0;
    if (maxCorrectStreak >= 2) {
        var hot = pickRandom(playersInGame.filter((p) => (p.gameData.correctStreak || 0) === maxCorrectStreak));
        candidates.push(`Alguien que su nombre empieza con "${initial(hot.name)}" ya respondió las últimas ${maxCorrectStreak} preguntas bien 🔥`);
    }

    var leader = ranked[0];
    if (canShowStreaks && leader && leader.gameData.prevRank !== undefined && leader.gameData.prevRank !== 1) {
        candidates.push(`Alguien que su nombre empieza con "${initial(leader.name)}" pasó al primer puesto 🚀`);
    }

    var climbers = canShowStreaks ? playersInGame.filter((p) => p.gameData.prevRank !== undefined && (p.gameData.prevRank - p.gameData.currentRank) >= 3) : [];
    if (climbers.length > 0) {
        var climber = pickRandom(climbers);
        candidates.push(`Alguien que su nombre empieza con "${initial(climber.name)}" escaló ${climber.gameData.prevRank - climber.gameData.currentRank} puestos en la tabla ⬆️`);
    }

    //shuffle so the same fact type doesn't always lead
    candidates.sort(() => Math.random() - 0.5);
    var facts = candidates.slice(0, 3);

    if (facts.length < 3 && playersInGame.length > 0) {
        var correctCount = playersInGame.filter((p) => (p.gameData.correctStreak || 0) > 0).length;
        var pct = Math.round((correctCount / playersInGame.length) * 100);
        if (pct === 100) {
            facts.push('¡Todos acertaron esta pregunta! 🎉');
        } else if (pct === 0) {
            facts.push('¡Nadie acertó esta pregunta! 😱');
        } else {
            facts.push(`El ${pct}% de los invitados acertó esta pregunta`);
        }
    }

    return facts;
}

//Called once a round ends (everyone answered or time ran out), before the reveal is
//broadcast: updates each player's streak/rank tracking, then decides whether this
//question gets the full leaderboard or a set of anonymized facts.
function buildReveal(game) {
    var playersInGame = players.getPlayers(game.hostId);
    var correctAnswer = game.gameData.correctAnswer;

    playersInGame.forEach((p) => {
        if (p.gameData.answer == correctAnswer) {
            p.gameData.correctStreak = (p.gameData.correctStreak || 0) + 1;
            p.gameData.wrongStreak = 0;
        } else {
            p.gameData.wrongStreak = (p.gameData.wrongStreak || 0) + 1;
            p.gameData.correctStreak = 0;
        }
    });

    var ranked = playersInGame.slice().sort((a, b) => b.gameData.score - a.gameData.score);
    ranked.forEach((p, i) => { p.gameData.currentRank = i + 1; });

    var reveal = LEADERBOARD_QUESTIONS.indexOf(game.gameData.question) !== -1
        ? {type: 'leaderboard', leaderboard: buildLeaderboard(game.hostId)}
        : {type: 'facts', facts: generateFacts(playersInGame, ranked, game.gameData.question)};
    var currentQuestion = QUIZ.questions[game.gameData.question - 1];
    if (currentQuestion && currentQuestion.explanation) reveal.explanation = currentQuestion.explanation;

    ranked.forEach((p) => { p.gameData.prevRank = p.gameData.currentRank; }); //for next round's comparison

    return reveal;
}

function start() {
    // Render assigns PORT dynamically; 3000 is the local fallback.
    var port = process.env.PORT || 3000;
    server.listen(port, () => {
        console.log("Juegos de Año Nuevo server listening on port " + port);
    });
}

start();

//When a connection to server is made from client
io.on('connection', (socket) => {

    //When host connects for the first time — this app now runs a single, fixed
    //quiz (the party quiz) behind a fixed pin, so there's no id to pick: just find it.
    //Requires the secret host code, since the pin itself (shown to every guest) is not
    //meant to grant hosting control.
    socket.on('host-join', async (data) => {
        try {
            if (!data || data.code !== HOST_CODE) {
                socket.emit('hostAuthFailed');
                return;
            }

            //Someone is already hosting (or was, before a refresh) — just take over
            //instead of spinning up a second game on the same pin.
            var existingGame = games.getGameByPin(GAME_PIN);
            if (existingGame) {
                var oldHostId = existingGame.hostId;
                existingGame.hostId = socket.id;

                //Re-point every already-joined player at the new host socket, same as
                //host-join-game does -- otherwise their records stay tagged with the
                //stale hostId and getPlayers(newHostId) below (and every later lookup)
                //can't find them.
                for (var i = 0; i < players.players.length; i++) {
                    if (players.players[i].hostId === oldHostId) {
                        players.players[i].hostId = socket.id;
                    }
                }

                socket.join(existingGame.pin);
                socket.emit('showGamePin', {pin: existingGame.pin});
                //Player list is otherwise only pushed on join/leave -- without this, a
                //host reloading/reconnecting to the lobby sees "0 conectados" until the
                //next player joins, even though people are already waiting.
                socket.emit('updatePlayerLobby', players.getPlayers(existingGame.hostId));
                return;
            }

            if (QUIZ.questions && QUIZ.questions.length) {
                games.addGame(GAME_PIN, socket.id, false, {playersAnswered: 0, questionLive: false, questionLoaded: false, gameid: 1, question: 1}); //Creates a game with pin and host id

                var game = games.getGame(socket.id); //Gets the game data

                socket.join(game.pin); //The host is joining a room based on the pin

                console.log('Game Created with pin:', game.pin);

                //Sending game pin to host so they can display it for players to join
                socket.emit('showGamePin', {
                    pin: game.pin
                });
            } else {
                socket.emit('noGameFound');
            }
        } catch (err) {
            console.error('host-join error:', err.message);
            socket.emit('noGameFound');
        }
    });

    //When the host connects from the game view — this fires both the first time the host
    //arrives here AND every time their browser reconnects (crash/refresh/WiFi blip),
    //since the game is looked up by pin (stable) instead of the previous socket's id
    //(which no longer exists once that socket is gone). On reconnect mid-game this
    //resumes at whatever question the game is currently on, rather than restarting.
    socket.on('host-join-game', async (data) => {
        try {
            var game = games.getGameByPin(data.pin);
            if (game) {
                var oldHostId = game.hostId;
                game.hostId = socket.id; //Changes the game host id to new host id
                socket.join(game.pin);

                for (var i = 0; i < players.players.length; i++) {
                    if (players.players[i].hostId === oldHostId) {
                        players.players[i].hostId = socket.id;
                    }
                }
                var playerData = players.getPlayers(game.hostId);
                var totalQuestions = QUIZ.questions.length;

                if (game.gameData.question > totalQuestions) {
                    //Host reconnected after the game had already ended — replay the
                    //final results instead of indexing past the last question.
                    socket.emit('GameOver', {leaderboard: buildLeaderboard(game.hostId)});
                } else {
                    var q = QUIZ.questions[game.gameData.question - 1];

                    //Note: the correct answer is deliberately withheld here and only
                    //revealed later via 'questionOver', once the round has actually ended —
                    //otherwise it would sit in the host's socket traffic for the entire
                    //question, visible to anyone with DevTools open on the host device.
                    socket.emit('gameQuestions', {
                        q1: q.question,
                        image: q.image,
                        a1: q.answers[0],
                        a2: q.answers[1],
                        a3: q.answers[2],
                        a4: q.answers[3],
                        playersInGame: playerData.length,
                        questionNumber: game.gameData.question,
                        totalQuestions: totalQuestions,
                        pending: playerData.filter((p) => p.gameData.answer === 0).map((p) => p.name)
                    });

                    //Note: players get the answer text via 'answerTexts' when their own
                    //player-join-game connects, not from this broadcast -- this only
                    //triggers navigation for whoever is still sitting on the lobby page.
                    io.to(game.pin).emit('gameStartedPlayer');
                    game.gameData.questionLive = true;
                    game.gameData.questionLoaded = true;
                    game.gameData.correctAnswer = q.correct; //cache so playerAnswer never has to re-hit the DB mid-race

                    //Reaching this branch means a question is genuinely loaded and live,
                    //which is exactly what "gameLive" is supposed to mean elsewhere (e.g.
                    //the disconnect handler uses it to decide whether a leaving player
                    //should be purged or kept for reconnect). Normally 'startGame' is what
                    //flips this, but this line also fires if the host's page reconnects
                    //directly (server restart, stale tab) without ever going through the
                    //lobby's "Empezar" -- without this, gameLive could stay false while a
                    //question was already showing, and a player's disconnect mid-navigation
                    //(joining the lobby -> being sent straight to the live question) would
                    //get wrongly treated as "left before the game started" and deleted,
                    //bouncing them back to the home page.
                    game.gameLive = true;
                }
            } else {
                socket.emit('noGameFound'); //No game was found, redirect user
            }
        } catch (err) {
            console.error('host-join-game error:', err.message);
            socket.emit('noGameFound');
        }
    });

    //When player connects for the first time
    socket.on('player-join', (params) => {

        //Pin is a typed-in word now (not a number), so match regardless of case/spacing
        var pin = (params.pin || '').toString().trim().toLowerCase();
        var game = games.getGameByPin(pin);

        if (!game) {
            socket.emit('noGameFound'); //Player is sent back to 'join' page because game was not found with pin
            return;
        }

        console.log('Player connected to game');

        players.addPlayer(game.hostId, socket.id, params.name, {score: 0, answer: 0}, params.token); //add player to game

        socket.join(pin); //Player is joining room based on pin

        var playersInGame = players.getPlayers(game.hostId); //Getting all players in game

        io.to(pin).emit('updatePlayerLobby', playersInGame); //Sending host player data to display

        //A question has already been loaded (late arrival after "Empezar", or a
        //reconnect while sitting on the lobby screen) -- without this they'd wait
        //forever for a one-time broadcast that already fired before they were
        //listening. Deliberately checked against questionLoaded, not gameLive: gameLive
        //flips true the instant "Empezar" is clicked, before the host's game page has
        //even fetched question 1 from the DB -- fast-forwarding on that alone raced
        //players straight into a "quiz not loaded yet" screen.
        if (game.gameData.questionLoaded) {
            socket.emit('gameStartedPlayer');
        }
    });

    //When the player connects from game view — also handles reconnection (screen lock,
    //WiFi drop): looked up by the player's stable token, not the previous socket id.
    socket.on('player-join-game', async (data) => {
        try {
            var player = players.getPlayerByToken(data.token);
            if (player) {
                var game = games.getGame(player.hostId);
                socket.join(game.pin);
                player.playerId = socket.id; //Update player id with socket id

                var playerData = players.getPlayers(game.hostId);
                socket.emit('playerGameData', playerData);

                //Also send the current question's answer text so the player's own tiles
                //are labeled, not just the shared screen -- covers both first entry and
                //a mid-question reconnect. Never includes which one is correct.
                //questionLive/myAnswer let the client re-derive its own UI state (already
                //answered and waiting? round already over, waiting for next question?)
                //instead of showing a blank answerable grid that silently does nothing --
                //this is what was happening when a reconnect mid-question left a player
                //tapping tiles that no longer matched what the server thought they'd done.
                var q = QUIZ.questions[game.gameData.question - 1];
                if (q) {
                    socket.emit('answerTexts', {
                        q1: q.question,
                        a1: q.answers[0],
                        a2: q.answers[1],
                        a3: q.answers[2],
                        a4: q.answers[3],
                        questionLive: game.gameData.questionLive,
                        myAnswer: player.gameData.answer,
                        //Not a leak of the correct tile -- only tells this player whether
                        //their own already-submitted answer was right, same as the
                        //real-time 'answerResult' they'd have gotten if they hadn't
                        //disconnected before it arrived.
                        myAnswerCorrect: player.gameData.answer !== 0 && player.gameData.answer === game.gameData.correctAnswer
                    });
                }
            } else {
                socket.emit('noGameFound'); //No player found
            }
        } catch (err) {
            console.error('player-join-game error:', err.message);
        }
    });

    //When a host or player leaves the site
    socket.on('disconnect', () => {
        var game = games.getGame(socket.id); //Finding game with socket.id
        //If a game hosted by that id is found, the socket disconnected is a host.
        //Deliberately a no-op: with a single fixed-pin game, a host disconnect (WiFi
        //blip, browser reload, closing the tab to switch devices) is expected and
        //recoverable -- 'host-join' reclaims the same game and its player list by pin.
        //Tearing the game down here used to also kick every waiting player back to the
        //join screen just because the host's tab reloaded. The only ways to actually
        //wipe the game now are the explicit 'resetGame' button and 'startGame'
        //(score/question reset for a fresh playthrough).
        if (!game) {
            //No game has been found, so it is a player socket that has disconnected
            var player = players.getPlayer(socket.id); //Getting player with socket.id
            //If a player has been found with that id
            if (player) {
                var hostId = player.hostId; //Gets id of host of the game
                var game = games.getGame(hostId); //Gets game data with hostId

                if (game && game.gameLive == false) {
                    var pin = game.pin; //Gets the pin of the game
                    players.removePlayer(socket.id); //Removes player from players class
                    var playersInGame = players.getPlayers(hostId); //Gets remaining players in game

                    io.to(pin).emit('updatePlayerLobby', playersInGame); //Sends data to host to update screen
                    socket.leave(pin); //Player is leaving the room

                }
            }
        }

    });

    //Sets data in player class to answer from player.
    //Synchronous end-to-end (no await/DB call) so two players answering back-to-back
    //can't interleave — the correct answer is cached on game.gameData when the
    //question loads, instead of being re-fetched here per player.
    socket.on('playerAnswer', function (num) {
        var player = players.getPlayer(socket.id);
        if (!player) return; //stale/unknown socket (e.g. answer arriving right after a disconnect) -- nothing to do
        var hostId = player.hostId;
        var playerNum = players.getPlayers(hostId);
        var game = games.getGame(hostId);
        if (!game) return;
        if (game.gameData.questionLive == true) { //if the question is still live
            player.gameData.answer = num;
            game.gameData.playersAnswered += 1;

            var correctAnswer = game.gameData.correctAnswer;
            //Checks player answer with correct answer
            if (num == correctAnswer) {
                player.gameData.score += 100;
                io.to(game.pin).emit('getTime', socket.id);
                socket.emit('answerResult', true);
            }

            //Checks if all players answered
            if (game.gameData.playersAnswered == playerNum.length) {
                game.gameData.questionLive = false; //Question has been ended bc players all answered under time
                var playerData = players.getPlayers(game.hostId);
                var reveal = buildReveal(game);
                io.to(game.pin).emit('questionOver', playerData, correctAnswer, reveal); //Tell everyone that question is over
            } else {
                //update host screen of num players answered
                io.to(game.pin).emit('updatePlayersAnswered', {
                    playersInGame: playerNum.length,
                    playersAnswered: game.gameData.playersAnswered,
                    pending: playerNum.filter((p) => p.gameData.answer === 0).map((p) => p.name)
                });
            }
        }
    });

    socket.on('getScore', function () {
        var player = players.getPlayer(socket.id);
        if (!player) return;
        socket.emit('newScore', player.gameData.score);
    });

    socket.on('time', function (data) {
        var time = data.time / 40;
        time = time * 100;
        var playerid = data.player;
        var player = players.getPlayer(playerid);
        if (!player) return; //the scoring player disconnected between answering and this bonus round-trip
        player.gameData.score += time;
    });

    //Fires both from the host's own 40s countdown and from the host clicking "Finalizar
    //pregunta" manually -- same event either way, guarded against firing twice (e.g. the
    //timer expiring right as the last player answers, or the host clicking the button at
    //the same moment) since the question could already have been ended by either path.
    socket.on('timeUp', function () {
        var game = games.getGame(socket.id);
        if (!game) return; //stale timer firing after the host reconnected under a new socket
        if (game.gameData.questionLive == false) return; //already ended
        game.gameData.questionLive = false;
        var playerData = players.getPlayers(game.hostId);
        var reveal = buildReveal(game);
        io.to(game.pin).emit('questionOver', playerData, game.gameData.correctAnswer, reveal);
    });

    socket.on('nextQuestion', async function () {
        try {
            var playerData = players.getPlayers(socket.id);
            //Reset players current answer to 0
            for (var i = 0; i < Object.keys(players.players).length; i++) {
                if (players.players[i].hostId == socket.id) {
                    players.players[i].gameData.answer = 0;
                }
            }

            var game = games.getGame(socket.id);
            game.gameData.playersAnswered = 0;
            game.gameData.questionLive = true;
            game.gameData.question += 1;
            if (QUIZ.questions.length >= game.gameData.question) {
                var questionNum = game.gameData.question - 1;
                var question = QUIZ.questions[questionNum].question;
                var questionImage = QUIZ.questions[questionNum].image;
                var answer1 = QUIZ.questions[questionNum].answers[0] || '';
                var answer2 = QUIZ.questions[questionNum].answers[1] || '';
                var answer3 = QUIZ.questions[questionNum].answers[2] || '';
                var answer4 = QUIZ.questions[questionNum].answers[3] || '';
                var correctAnswer = QUIZ.questions[questionNum].correct;
                game.gameData.correctAnswer = correctAnswer; //re-cache for this question, same reasoning as host-join-game

                socket.emit('gameQuestions', {
                    q1: question,
                    image: questionImage,
                    a1: answer1,
                    a2: answer2,
                    a3: answer3,
                    a4: answer4,
                    playersInGame: playerData.length,
                    questionNumber: questionNum + 1,
                    totalQuestions: QUIZ.questions.length,
                    pending: playerData.map((p) => p.name) //answers were just reset to 0 above, so everyone's pending
                });

                //Players see the answer text on their own tiles too (player-join-game covers
                //first entry/reconnect via 'answerTexts'; this covers the normal in-page case)
                io.to(game.pin).emit('nextQuestionPlayer', {q1: question, a1: answer1, a2: answer2, a3: answer3, a4: answer4});
            } else {
                //Game genuinely over -- clear questionLoaded so a player joining fresh
                //before the host restarts (new /host/ session, "Empezar" not clicked yet)
                //sits in the lobby like normal, instead of getting fast-forwarded straight
                //into this now-stale finished question.
                game.gameData.questionLive = false;
                game.gameData.questionLoaded = false;
                io.to(game.pin).emit('GameOver', {leaderboard: buildLeaderboard(game.hostId)});
            }
        } catch (err) {
            console.error('nextQuestion error:', err.message);
        }
    });

    //When the host starts the game -- always a fresh playthrough from question 1, even
    //if this same fixed-pin game was already played to the end before (testing, or
    //literally playing again at the party). Only ever fires from the pre-game lobby,
    //never mid-game, so resetting here is always what "Empezar" should mean.
    socket.on('startGame', () => {
        var game = games.getGame(socket.id); //Get the game based on socket.id
        if (!game) return;

        game.gameData.question = 1;
        game.gameData.playersAnswered = 0;
        game.gameData.questionLive = false;
        game.gameData.questionLoaded = false; //no question is actually prepared yet -- host-join-game sets this once question 1 loads
        game.gameData.correctAnswer = undefined;

        var playersInGame = players.getPlayers(game.hostId);
        playersInGame.forEach((p) => {
            p.gameData.score = 0;
            p.gameData.answer = 0;
            p.gameData.correctStreak = 0;
            p.gameData.wrongStreak = 0;
            p.gameData.currentRank = undefined;
            p.gameData.prevRank = undefined;
        });

        game.gameLive = true;
        socket.emit('gameStarted'); //Tell the host it's OK to move to the game view
    });

    //Full reset from the pin lobby: wipes progress AND the connected-player list, and
    //kicks anyone still sitting on a lobby/game/podium screen back to the join page.
    //"Empezar" alone only resets scores for players still in the roster -- this is for
    //when the host wants a guaranteed clean slate (e.g. stale players who disconnected
    //mid-game never got cleared, or starting a brand new round of the party).
    socket.on('resetGame', () => {
        var game = games.getGame(socket.id);
        if (!game) return;

        var playersInGame = players.getPlayers(game.hostId);
        playersInGame.forEach((p) => players.removePlayer(p.playerId));

        game.gameData.question = 1;
        game.gameData.playersAnswered = 0;
        game.gameData.questionLive = false;
        game.gameData.questionLoaded = false;
        game.gameData.correctAnswer = undefined;
        game.gameLive = false;

        io.to(game.pin).emit('gameReset'); //send any connected players back to the join screen
        io.to(game.pin).emit('updatePlayerLobby', []);
        socket.emit('showGamePin', {pin: game.pin}); //host stays put on the now-empty lobby
    });

});
