package com.castgame.engine

import com.castgame.engine.bitsus.BitSus
import com.castgame.engine.bitsus.BundledQuestions
import com.castgame.engine.countdown.BundledConundrums
import com.castgame.engine.countdown.Countdown
import com.castgame.engine.crosstiles.Crosstiles
import com.castgame.engine.doubletake.DoubleTake
import com.castgame.engine.harmony.BundledLines
import com.castgame.engine.harmony.Harmony
import com.castgame.engine.headstart.BundledCategories
import com.castgame.engine.headstart.HeadStart
import com.castgame.engine.highfive.HighFive
import com.castgame.engine.looselydefined.BundledLooseWords
import com.castgame.engine.looselydefined.LooselyDefined
import com.castgame.engine.map.WorldMap
import com.castgame.engine.mistitled.BundledPrompts
import com.castgame.engine.mistitled.Mistitled
import com.castgame.engine.oddoneout.BundledBoards
import com.castgame.engine.oddoneout.OddOneOut
import com.castgame.engine.quiz.BundledPlaces
import com.castgame.engine.quiz.Capital
import com.castgame.engine.quiz.Event
import com.castgame.engine.quiz.Flags
import com.castgame.engine.quiz.Geography
import com.castgame.engine.quiz.History
import com.castgame.engine.quiz.Music
import com.castgame.engine.quiz.Quiz
import com.castgame.engine.quiz.Tune
import com.castgame.engine.rummy.Rummy
import com.castgame.engine.saynomore.BundledBoardWords
import com.castgame.engine.saynomore.SayNoMore
import com.castgame.engine.sketchit.BundledSketchWords
import com.castgame.engine.sketchit.SketchIt
import com.castgame.engine.threads.LooseThreads
import com.castgame.engine.tileheist.TileHeist
import com.castgame.engine.tonguetied.BundledCards
import com.castgame.engine.tonguetied.TongueTied
import com.castgame.engine.words.BundledDefinitions
import com.castgame.engine.words.BundledWords

/**
 * Every game, in the order they're on the shelf, two to a row. Games in similar colours aren't next to each other
 * or one above the other. The app, the dev server and GameRulesTest all use this list.
 */
object BundledGames {
    /**
     * Reads some files, so call it off the main thread, and keep what it returns. The big ones wait for
     * [GameDefinition.prepare]. [seen] is what has come up before, and the games add to it.
     */
    fun load(seen: SeenByGame = SeenByGame()): List<GameDefinition> {
        val words = BundledWords.load()
        val definitions = BundledDefinitions.load()
        val world = WorldMap.load()
        val asked = seen.of("quiz")
        return listOf(
            Crosstiles(words, definitions),
            SketchIt(BundledSketchWords.load(), seen.of("sketchit")),
            Countdown(words, definitions, BundledConundrums.load(), seen.of("countdown")),
            TileHeist(words),
            Mistitled(BundledPrompts.load(), seen.of("mistitled")),
            Harmony(BundledLines.load(), seen.of("harmony")),
            TongueTied(BundledCards.load(), seen.of("tonguetied")),
            Rummy(),
            DoubleTake(),
            HighFive(),
            LooseThreads(words, definitions),
            Quiz(listOf(Geography(BundledPlaces.load(), Flags.load(), Capital.load(), world, asked), Music(Tune.load(), asked), History(Event.load(), asked)), world),
            HeadStart(BundledCategories.load(), words, seen.of("headstart")),
            SayNoMore(BundledBoardWords.load(), words, seen.of("saynomore")),
            BitSus(BundledQuestions.load(), seen.of("bitsus")),
            OddOneOut(BundledBoards.load(), seen.of("oddoneout")),
            LooselyDefined(BundledLooseWords.load(), seen.of("looselydefined")),
        )
    }
}
