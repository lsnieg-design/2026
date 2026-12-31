var socket = io();

//Stored in sessionStorage (survives page navigation, not tab close) so this player
//keeps their identity — and score — across reconnects (screen lock, WiFi drop).
function getPlayerToken(){
    var token = sessionStorage.getItem('playerToken');
    if(!token){
        token = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2);
        sessionStorage.setItem('playerToken', token);
    }
    return token;
}

//When player connects to server
socket.on('connect', function() {

    var params = jQuery.deparam(window.location.search); //Gets data from url

    //Tell server that it is player connection
    socket.emit('player-join', {pin: params.pin, name: params.name, token: getPlayerToken()});
});

//Boot player back to join screen if game pin has no match
socket.on('noGameFound', function(){
    window.location.href = '../';
});
//If the host disconnects, then the player is booted to main screen
socket.on('hostDisconnect', function(){
    window.location.href = '../';
});
//Host hit "Reiniciar juego" -- send everyone back to rejoin fresh
socket.on('gameReset', function(){
    window.location.href = '../';
});

//When the host clicks start game, the player screen changes
socket.on('gameStartedPlayer', function(){
    window.location.href = "/player/game/";
});


