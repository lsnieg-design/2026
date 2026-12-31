var socket = io();
var currentPin; //kept so we can navigate to the game view by pin, not a socket id that won't survive reconnects

//Host code is only kept for this tab's session -- entering it again is expected if the
//browser is closed, but a refresh/reconnect (WiFi blip) shouldn't kick the host back to
//the auth screen mid-party.
function submitHostCode(){
    var code = document.getElementById('hostCode').value;
    sessionStorage.setItem('hostCode', code);
    document.getElementById('hostAuthError').classList.remove('is-visible');
    socket.emit('host-join', {code: code});
}

document.getElementById('hostCode').addEventListener('keydown', function(e){
    if(e.key === 'Enter'){
        submitHostCode();
    }
});

//When host connects to server
socket.on('connect', function() {

    document.getElementById('players').innerHTML = "";

    var savedCode = sessionStorage.getItem('hostCode');
    if(savedCode){
        socket.emit('host-join', {code: savedCode});
    }
});

socket.on('hostAuthFailed', function(){
    sessionStorage.removeItem('hostCode');
    document.getElementById('hostAuthError').classList.add('is-visible');
});

socket.on('showGamePin', function(data){
   currentPin = data.pin;
   document.getElementById('gamePinText').textContent = data.pin;
   document.getElementById('authWrap').style.display = 'none';
   document.getElementById('lobbyWrap').style.display = 'block';
});

//Adds player's name to screen and updates player count
socket.on('updatePlayerLobby', function(data){

    var playersEl = document.getElementById('players');
    playersEl.innerHTML = "";

    for(var i = 0; i < data.length; i++){
        var chip = document.createElement('span');
        chip.className = 'player-chip';
        chip.textContent = data[i].name;
        playersEl.appendChild(chip);
    }

    document.getElementById('playerCount').textContent = data.length;
    document.getElementById('playerCountPlural').textContent = data.length == 1 ? "" : "s";
    document.getElementById('emptyState').style.display = data.length == 0 ? "block" : "none";

});

//Tell server to start game if button is clicked
function startGame(){
    socket.emit('startGame');
}
function endGame(){
    window.location.href = "/";
}

//Wipes progress AND the connected-player list -- a stronger reset than "Empezar" alone,
//for when players never left cleanly, or the host wants a guaranteed clean slate.
function resetGame(){
    if(confirm('Esto borra los puntajes y desconecta a todos los invitados. ¿Reiniciar de cero?')){
        socket.emit('resetGame');
    }
}

//When server starts the game
socket.on('gameStarted', function(){
    console.log('Game Started!');
    window.location.href = "/host/game/?pin=" + currentPin;
});

socket.on('noGameFound', function(){
   window.location.href = '../../';//Redirect user to 'join game' page
});

