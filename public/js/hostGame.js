var socket = io();

var params = jQuery.deparam(window.location.search); //Gets the pin from url

var timer;

var TIMER_SECONDS = 40;
var time = TIMER_SECONDS;

//Fires on first load AND on every automatic reconnect (WiFi blip, browser refresh) —
//the pin lives in the URL, not a socket id, so this is what lets the host recover an
//in-progress game instead of losing it.
socket.on('connect', function() {
    socket.emit('host-join-game', {pin: params.pin});
});

socket.on('noGameFound', function(){
   window.location.href = '../../';//Redirect user to 'join game' page
});

function resetTileState(){
    for(var i = 1; i <= 4; i++){
        var tile = document.getElementById('answer' + i);
        tile.classList.remove('tile-dim', 'tile-correct');
        document.getElementById('bar' + i).style.height = '0%';
    }
}

socket.on('gameQuestions', function(data){
    resetTileState();

    //textContent (not innerHTML) since question/answer text comes from user-authored quiz data
    document.getElementById('question').textContent = data.q1;
    document.getElementById('answer1Text').textContent = data.a1;
    document.getElementById('answer2Text').textContent = data.a2;
    document.getElementById('answer3Text').textContent = data.a3;
    document.getElementById('answer4Text').textContent = data.a4;
    [data.a1, data.a2, data.a3, data.a4].forEach(function(answer, index){
        document.getElementById('answer' + (index + 1)).style.display = answer ? '' : 'none';
    });

    var img = document.getElementById('questionImage');
    if(data.image){
        img.src = data.image;
        img.style.display = "block";
    }else{
        img.style.display = "none";
    }

    document.getElementById('playersAnswered').textContent = "Respondieron 0 / " + data.playersInGame;
    document.getElementById('questionNum').textContent = "Pregunta " + data.questionNumber + " / " + data.totalQuestions;
    document.getElementById('nextQButton').style.display = "none";
    document.getElementById('endQButton').style.display = "block";
    document.getElementById('revealPanel').classList.remove('is-visible');
    updatePending(data.pending);

    updateTimer();
});

socket.on('updatePlayersAnswered', function(data){
   document.getElementById('playersAnswered').textContent = "Respondieron " + data.playersAnswered + " / " + data.playersInGame;
   updatePending(data.pending);
});

//Chips listing who still hasn't answered -- lets the host see at a glance who's stuck
//(dropped connection, put the phone down) instead of just a bare "3 / 5" count.
function updatePending(names){
    var panel = document.getElementById('pendingPanel');
    var list = document.getElementById('pendingList');
    list.innerHTML = "";

    if(!names || names.length === 0){
        panel.classList.remove('is-visible');
        return;
    }

    panel.classList.add('is-visible');
    names.forEach(function(name){
        var chip = document.createElement('span');
        chip.className = 'pending-chip';
        chip.textContent = name; //textContent: player-chosen names, never trust as markup
        list.appendChild(chip);
    });
}

//Lets the host end a round early (e.g. everyone visible has answered but the count is
//off because someone dropped their phone) instead of waiting out the full countdown.
//Same event the countdown fires on timeout -- the server ignores a duplicate if both
//end up firing close together.
function endQuestion(){
    socket.emit('timeUp');
}

socket.on('questionOver', function(playerData, correct, reveal){
    clearInterval(timer);
    var counts = {1: 0, 2: 0, 3: 0, 4: 0};
    var total = 0;

    document.getElementById('timerText').classList.remove('timer-low');

    for(var i = 0; i < playerData.length; i++){
        var answer = playerData[i].gameData.answer;
        if(counts[answer] !== undefined){
            counts[answer] += 1;
        }
        total += 1;
    }

    for(var i = 1; i <= 4; i++){
        var pct = total > 0 ? (counts[i] / total * 100) : 0;
        document.getElementById('bar' + i).style.height = pct + '%';

        var tile = document.getElementById('answer' + i);
        if(i == correct){
            tile.classList.add('tile-correct');
        }else{
            tile.classList.add('tile-dim');
        }
    }

    if(reveal){
        showReveal(reveal);
    }

    document.getElementById('endQButton').style.display = "none";
    updatePending([]);
    document.getElementById('nextQButton').style.display = "block";
});

//Between-question reveal: either 3 anonymized highlights, or (after questions 3/7/11)
//the full standings so far.
function showReveal(reveal){
    var panel = document.getElementById('revealPanel');
    var eyebrow = document.getElementById('revealEyebrow');
    var factsList = document.getElementById('factsList');
    var leaderboardList = document.getElementById('revealLeaderboardList');

    factsList.innerHTML = "";
    leaderboardList.innerHTML = "";

    if(reveal.type === 'leaderboard'){
        eyebrow.textContent = "Tabla de posiciones";
        leaderboardList.style.display = "flex";
        factsList.style.display = "none";

        (reveal.leaderboard || []).forEach(function(entry, index){
            var row = document.createElement('li');
            row.className = 'podium-row';

            var rank = document.createElement('span');
            rank.className = 'podium-rank';
            rank.textContent = index + 1;

            var name = document.createElement('span');
            name.className = 'podium-name';
            name.textContent = entry.name; //textContent: player-chosen names must never be parsed as HTML

            var score = document.createElement('span');
            score.className = 'podium-score tnum';
            score.textContent = entry.score + ' pts';

            row.appendChild(rank);
            row.appendChild(name);
            row.appendChild(score);
            leaderboardList.appendChild(row);
        });
    }else{
        eyebrow.textContent = "Datos curiosos";
        factsList.style.display = "flex";
        leaderboardList.style.display = "none";

        (reveal.facts || []).forEach(function(fact){
            var li = document.createElement('li');
            li.className = 'fact-row';
            li.textContent = fact; //textContent: names are anonymized to an initial, but treat as data regardless
            factsList.appendChild(li);
        });
        if(reveal.explanation){
            var explanation = document.createElement('li');
            explanation.className = 'fact-row';
            explanation.textContent = reveal.explanation;
            factsList.appendChild(explanation);
        }
    }

    void panel.offsetWidth; //restart the entrance animation each round
    panel.classList.add('is-visible');
}

function nextQuestion(){
    socket.emit('nextQuestion'); //Tell server to start new question
}

function updateTimer(){
    clearInterval(timer); //a reconnect can call this again while the previous interval is still running
    time = TIMER_SECONDS;
    document.getElementById('num').textContent = time;
    document.getElementById('timerText').classList.remove('timer-low');

    timer = setInterval(function(){
        time -= 1;
        document.getElementById('num').textContent = time;

        if(time <= 10){
            document.getElementById('timerText').classList.add('timer-low');
        }

        if(time == 0){
            socket.emit('timeUp');
        }
    }, 1000);
}

socket.on('GameOver', function(data){
    clearInterval(timer);

    document.getElementById('questionStage').style.display = "none";
    document.getElementById('podiumStage').style.display = "block";

    var list = document.getElementById('podiumList');
    list.innerHTML = "";

    var leaderboard = data.leaderboard || [];

    leaderboard.forEach(function(entry, index){
        var row = document.createElement('li');
        row.className = 'podium-row';

        var rank = document.createElement('span');
        rank.className = 'podium-rank';
        rank.textContent = index + 1;

        var name = document.createElement('span');
        name.className = 'podium-name';
        name.textContent = entry.name; //textContent: player-chosen names must never be parsed as HTML

        var score = document.createElement('span');
        score.className = 'podium-score tnum';
        score.textContent = entry.score + ' pts';

        row.appendChild(rank);
        row.appendChild(name);
        row.appendChild(score);
        list.appendChild(row);
    });

    if(typeof fireConfetti === 'function'){
        fireConfetti('confettiCanvas');
    }
});

socket.on('getTime', function(player){
    socket.emit('time', {
        player: player,
        time: time
    });
});
