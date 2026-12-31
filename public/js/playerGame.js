var socket = io();
var playerAnswered = false;
var correct = false;

//Fires on first load AND on every automatic reconnect (screen lock, WiFi drop) — the
//token lives in sessionStorage, not a socket id, so this is what lets a player recover
//their place and score in the game instead of getting bounced back to the join screen.
socket.on('connect', function() {
    socket.emit('player-join-game', {token: sessionStorage.getItem('playerToken')});
    //Tile state gets resynced from the server's answer via 'answerTexts' below, not
    //blindly reset here -- resetting unconditionally is what left a reconnected player's
    //UI showing blank tiles while the server still thought they'd already answered,
    //so tapping again did nothing.
});

socket.on('noGameFound', function(){
    window.location.href = '../../';//Redirect user to 'join game' page
});

function resetTiles(){
    for(var i = 1; i <= 4; i++){
        var tile = document.getElementById('answer' + i);
        tile.classList.remove('tile-selected', 'tile-hidden');
    }
}

//Fills in the answer text on each tile (textContent: answer text is user-authored quiz
//content, never trust it as markup) and resyncs the whole screen to match what the
//server actually has on record -- this fires on first entry AND every reconnect, so it
//has to cover "haven't answered yet", "already answered, waiting", and "round already
//ended, waiting for next question" instead of assuming a fresh unanswered question.
socket.on('answerTexts', function(data){
    document.getElementById('questionText').textContent = data.q1;
    document.getElementById('answer1Text').textContent = data.a1;
    document.getElementById('answer2Text').textContent = data.a2;
    document.getElementById('answer3Text').textContent = data.a3;
    document.getElementById('answer4Text').textContent = data.a4;
    [data.a1, data.a2, data.a3, data.a4].forEach(function(answer, index){
        document.getElementById('answer' + (index + 1)).style.display = answer ? '' : 'none';
    });

    var stage = document.getElementById('playerStage');
    var message = document.getElementById('message');
    stage.classList.remove('is-correct', 'is-incorrect');
    message.classList.remove('is-visible');
    document.getElementById('answerGrid').style.display = 'grid';
    resetTiles();

    if(data.myAnswer){
        playerAnswered = true;
        correct = !!data.myAnswerCorrect; //resync in case the original real-time 'answerResult' never reached this socket
        for(var i = 1; i <= 4; i++){
            var tile = document.getElementById('answer' + i);
            tile.classList.add(i == data.myAnswer ? 'tile-selected' : 'tile-hidden');
        }
    }else{
        playerAnswered = false;
    }

    if(data.questionLive === false){
        //Reconnected after the round already ended (missed the 'questionOver'
        //broadcast entirely) -- don't leave an answerable-looking grid on screen.
        document.getElementById('answerGrid').style.display = 'none';
        message.textContent = 'Ronda terminada, esperando la próxima pregunta…';
        message.classList.add('is-visible');
    }
});

function answerSubmitted(num){
    if(playerAnswered == false){
        playerAnswered = true;

        socket.emit('playerAnswer', num);//Sends player answer to server

        for(var i = 1; i <= 4; i++){
            var tile = document.getElementById('answer' + i);
            if(i == num){
                tile.classList.add('tile-selected');
            }else{
                tile.classList.add('tile-hidden');
            }
        }
    }
}

//Get results on last question
socket.on('answerResult', function(data){
    if(data == true){
        correct = true;
    }
});

socket.on('questionOver', function(data){
    var stage = document.getElementById('playerStage');
    var message = document.getElementById('message');

    stage.classList.remove('is-correct', 'is-incorrect');
    message.classList.remove('is-visible');

    if(correct == true){
        stage.classList.add('is-correct');
        message.textContent = "¡Correcto!";
    }else{
        stage.classList.add('is-incorrect');
        message.textContent = "¡Incorrecto!";
    }

    //Force reflow so the entrance animation replays every question
    void message.offsetWidth;
    message.classList.add('is-visible');

    document.getElementById('answerGrid').style.display = "none";
    socket.emit('getScore');
});

socket.on('newScore', function(data){
    document.getElementById('scoreText').textContent = "Puntos: " + Math.round(data);
});

socket.on('nextQuestionPlayer', function(data){
    correct = false;
    playerAnswered = false;

    var stage = document.getElementById('playerStage');
    stage.classList.remove('is-correct', 'is-incorrect');

    document.getElementById('message').classList.remove('is-visible');
    document.getElementById('answerGrid').style.display = "grid";
    resetTiles();

    if(data){
        document.getElementById('questionText').textContent = data.q1;
        document.getElementById('answer1Text').textContent = data.a1;
        document.getElementById('answer2Text').textContent = data.a2;
        document.getElementById('answer3Text').textContent = data.a3;
        document.getElementById('answer4Text').textContent = data.a4;
        [data.a1, data.a2, data.a3, data.a4].forEach(function(answer, index){
            document.getElementById('answer' + (index + 1)).style.display = answer ? '' : 'none';
        });
    }
});

socket.on('hostDisconnect', function(){
    window.location.href = "../../";
});
//Host hit "Reiniciar juego" -- send everyone back to rejoin fresh
socket.on('gameReset', function(){
    window.location.href = "../../";
});

socket.on('playerGameData', function(data){
   for(var i = 0; i < data.length; i++){
       if(data[i].playerId == socket.id){
           //textContent: player names are user-authored, never trust them as markup
           document.getElementById('nameText').textContent = "Nombre: " + data[i].name;
           document.getElementById('scoreText').textContent = "Puntos: " + data[i].gameData.score;
       }
   }
});

socket.on('GameOver', function(){
    var stage = document.getElementById('playerStage');
    stage.classList.remove('is-correct', 'is-incorrect');

    document.getElementById('answerGrid').style.display = "none";

    var message = document.getElementById('message');
    message.textContent = "¡Juego terminado! Gracias por participar 🎉";
    message.classList.add('is-visible');
});
