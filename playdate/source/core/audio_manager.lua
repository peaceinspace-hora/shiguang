-- AudioManager（M1 精簡版）：用合成器做機械回饋音，不需要任何音檔。
-- Low-pass 濾波與 fileplayer 串流留到 Milestone 5。

local snd <const> = playdate.sound

AudioManager = {}

local gear = snd.synth.new(snd.kWaveSquare)
gear:setADSR(0, 0.03, 0, 0)

local clunk = snd.synth.new(snd.kWaveNoise)
clunk:setADSR(0, 0.12, 0, 0)

local click = snd.synth.new(snd.kWaveTriangle)
click:setADSR(0, 0.05, 0, 0)

function AudioManager.gearTick(direction)
    local base = direction and direction > 0 and 900 or 760
    gear:playNote(base + math.random(-40, 40), 0.18, 0.03)
end

function AudioManager.jamClunk()
    clunk:playNote(180, 0.7, 0.12)
end

function AudioManager.blockedRattle()
    clunk:playNote(320, 0.3, 0.04)
end

function AudioManager.unjamClick()
    click:playNote(1200, 0.5, 0.05)
end

function AudioManager.viewSwitch()
    click:playNote(600, 0.2, 0.03)
end
