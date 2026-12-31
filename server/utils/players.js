class Players {
    constructor () {
        this.players = [];
    }
    addPlayer(hostId, playerId, name, gameData, token){
        //A returning browser (same token) joining a new game must not leave its old
        //record from a previous game behind — otherwise getPlayerByToken could later
        //match that stale entry instead of this one.
        if(token){
            this.players = this.players.filter((player) => player.token !== token);
        }
        var player = {hostId, playerId, name, gameData, token};
        this.players.push(player);
        return player;
    }
    removePlayer(playerId){
        var player = this.getPlayer(playerId);

        if(player){
            this.players = this.players.filter((player) => player.playerId !== playerId);
        }
        return player;
    }
    getPlayer(playerId){
        return this.players.filter((player) => player.playerId === playerId)[0]
    }
    //Unlike playerId (the current socket, which changes on every reconnect), token is
    //generated once by the player's browser and stored in sessionStorage — it's what
    //lets a phone that drops WiFi mid-game find its way back to the same player record.
    getPlayerByToken(token){
        return this.players.filter((player) => player.token === token)[0]
    }
    getPlayers(hostId){
        return this.players.filter((player) => player.hostId === hostId);
    }
}

module.exports = {Players};