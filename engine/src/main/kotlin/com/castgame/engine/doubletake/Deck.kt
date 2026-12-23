package com.castgame.engine.doubletake

import kotlin.random.Random

/**
 * Cards where any two have exactly one picture in common.
 *
 * It's the same sum as drawing lines on a grid: two lines that aren't parallel cross once. Each card is
 * a line and its pictures are the points on it. Parallel lines meet too, at one extra point for each
 * direction. It only comes out right when a row of the grid, one less than the pictures on a card, is
 * a prime number.
 */
internal object Deck {
    /** How many there are to choose from (`PICTURES` in pictures.js), which is every one an 8-picture deck needs. */
    const val PICTURES = 57

    /** A deck in a random order, with its pictures in a random order on each card. */
    fun deal(perCard: Int, rng: Random): List<List<Int>> {
        val lines = lines(perCard - 1)
        // A smaller deck doesn't use them all, so which ones it has changes from game to game.
        val pictures = (0 until PICTURES).shuffled(rng)
        return lines.map { line -> line.map(pictures::get).shuffled(rng) }.shuffled(rng)
    }

    private fun lines(size: Int): List<List<Int>> {
        fun point(x: Int, y: Int) = x * size + y
        fun direction(slope: Int) = size * size + slope
        val sloping = (0 until size).flatMap { slope ->
            (0 until size).map { start -> (0 until size).map { x -> point(x, (slope * x + start) % size) } + direction(slope) }
        }
        val upright = (0 until size).map { x -> (0 until size).map { y -> point(x, y) } + direction(size) }
        return sloping + upright + listOf((0..size).map(::direction))
    }
}
