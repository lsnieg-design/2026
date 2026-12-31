class LiveGames {
    constructor () {
        this.games = [];
    }
    addGame(pin, hostId, gameLive, gameData){
        var game = {pin, hostId, gameLive, gameData};
        this.games.push(game);
        return game;
    }
    removeGame(hostId){
        var game = this.getGame(hostId);
        
        if(game){
            this.games = this.games.filter((game) => game.hostId !== hostId);
        }
        return game;
    }
    getGame(hostId){
        return this.games.filter((game) => game.hostId === hostId)[0]
    }
    //hostId rotates every time the host's browser (re)connects; pin doesn't. This is
    //what lets the host recover an in-progress game after a crash/refresh.
    getGameByPin(pin){
        return this.games.filter((game) => game.pin == pin)[0]
    }
}

module.exports = {LiveGames};