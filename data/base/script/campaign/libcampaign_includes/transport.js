
////////////////////////////////////////////////////////////////////////////////
// Transporter management.
////////////////////////////////////////////////////////////////////////////////

//;; ## camIsTransporter(gameObject)
//;;
//;; Determine if the object is a transporter.
//;;
//;; @param {Object} gameObject
//;; @returns {boolean}
//;;
function camIsTransporter(gameObject)
{
	if (!camDef(gameObject) || !gameObject)
	{
		return false;
	}
	if (gameObject.type !== DROID)
	{
		camTrace("Attempted to check if a non-droid object is a transporter.");
		return false;
	}
	return gameObject.droidType === DROID_SUPERTRANSPORTER;
}

//;; ## camSetupTransporter(placeX, placeY, exitX, exitY)
//;;
//;; A convenient function for placing the standard campaign transport for loading in pre-away missions.
//;; The exit point for the transport is set up as well.
//;;
//;; @param {number} placeX
//;; @param {number} placeY
//;; @param {number} exitX
//;; @param {number} exitY
//;; @returns {void}
//;;
function camSetupTransporter(placeX, placeY, exitX, exitY)
{
	addDroid(CAM_HUMAN_PLAYER, placeX, placeY, cam_trComps.name, cam_trComps.body, cam_trComps.propulsion, "", "", cam_trComps.weapon);
	setTransporterExit(exitX, exitY, CAM_HUMAN_PLAYER);
}

//;; ## camRemoveEnemyTransporterBlip()
//;;
//;; Removes the last blip that an enemy transporter left behind, if any.
//;;
//;; @returns {void}
//;;
function camRemoveEnemyTransporterBlip()
{
	if (camDef(__camTransporterMessage))
	{
		hackRemoveMessage(__camTransporterMessage, PROX_MSG, CAM_HUMAN_PLAYER);
		__camTransporterMessage = undefined;
	}
}

//////////// privates

// returns true if transporter was launched,
// false if transporter is already on map,
// throws error if queue is empty.
function __camDispatchTransporterUnsafe()
{
	if (__camTransporterQueue.length === 0)
	{
		camDebug("Transporter queue empty!");
		return false;
	}
	const __OFFSET = 1; //Increaze LZ "no go" zone area a bit
	const args = __camTransporterQueue[0];
	const __PLAYER = args.player;
	const pos = args.position;
	const list = args.list;
	const data = args.data;
	if (camDef(__camIncomingTransports[__PLAYER]))
	{
		camTrace("Transporter already on map for player", __PLAYER + ", delaying.");
		return false;
	}
	__camTransporterQueue.shift(); // what could possibly go wrong?
	if (!camDef(__camPlayerTransports[__PLAYER]))
	{
		camTrace("Creating a transporter for player", __PLAYER);
		__camPlayerTransports[__PLAYER] = addDroid(__PLAYER, -1, -1,
		                                         cam_trComps.name,
		                                         cam_trComps.body,
		                                         cam_trComps.propulsion, "", "",
		                                         cam_trComps.weapon);
	}
	const transporter = __camPlayerTransports[__PLAYER];
	const droids = [];
	for (let i = 0, l = list.length; i < l; ++i)
	{
		const template = list[i];
		const __PROP = __camChangePropulsion(template.prop, __PLAYER);
		const droid = addDroid(__PLAYER, -1, -1, "Reinforcement", template.body, __PROP, "", "", template.weap);
		droids.push(droid);
		addDroidToTransporter(transporter, droid);
	}
	__camIncomingTransports[__PLAYER] = {
		droids: droids,
		message: args.data.message,
		order: args.order,
		data: args.order_data,
	};
	camTrace("Incoming transport with", droids.length,
	         "droids for player", __PLAYER +
	         ", queued transports", __camTransporterQueue.length);
	setNoGoArea(pos.x - __OFFSET, pos.y - __OFFSET, pos.x + __OFFSET, pos.y + __OFFSET, __PLAYER);
	if (__PLAYER !== CAM_HUMAN_PLAYER)
	{
		const __DEFINED_BLIP_REMOVAL = camDef(data.ignoreBlipRemoval);
		if (!__DEFINED_BLIP_REMOVAL || (__DEFINED_BLIP_REMOVAL && !data.ignoreBlipRemoval))
		{
			camRemoveEnemyTransporterBlip(); //Delete previous enemy reinforcement transport blip.
		}
		playSound(cam_sounds.transport.enemyTransportDetected);
	}
	setTransporterExit(data.exit.x, data.exit.y, __PLAYER);
	// will guess which transporter to start, automagically
	startTransporterEntry(data.entry.x, data.entry.y, __PLAYER);
	return true;
}

function __camDispatchTransporterSafe(player, position, list, data)
{
	if (!profile("__camDispatchTransporterUnsafe"))
	{
		queue("__camDispatchTransporterSafe", camSecondsToMilliseconds(1));
	}
}

function __camLandTransporter(player, pos)
{
	const ti = __camIncomingTransports[player];
	if (!camDef(ti))
	{
		camDebug("Unhandled transporter for player", player);
		return;
	}
	if (camDef(ti.message))
	{
		__camTransporterMessage = ti.message;
		hackAddMessage(ti.message, PROX_MSG, CAM_HUMAN_PLAYER, false);
	}
	else
	{
		__camTransporterMessage = undefined;
	}
	camTrace("Landing transport for player", player);
	playSound(cam_sounds.transport.incomingEnemyTransport, pos.x, pos.y, 0);
	camManageGroup(camMakeGroup(ti.droids), ti.order, ti.data);
	if (player !== CAM_HUMAN_PLAYER)
	{
		for (let i = 0, len = ti.droids.length; i < len; ++i)
		{
			camSetEnemyDroidExperience(ti.droids[i]);
		}
	}
}

function __camRemoveIncomingTransporter(player)
{
	// allow the next transporter to enter
	if (camDef(__camIncomingTransports[player]))
	{
		delete __camIncomingTransports[player];
	}
}

function __camTransporterReinforcementTimeUpdate(transporter)
{
	if ((transporter.player !== CAM_HUMAN_PLAYER) ||
		(!tweakOptions.changeReinforcementTimer) ||
		(__camWinLossCallback === CAM_VICTORY_TIMEOUT || __camWinLossCallback === CAM_VICTORY_PRE_OFFWORLD) ||
		(__camVictoryData.reinforcements < 0) ||
		(!getResearch("R-Vehicle-Body05", CAM_HUMAN_PLAYER).done)) // Easy way to delay this feature until the player has the Cobra body researched.
	{
		return;
	}
	if (__camLZCompromisedTicker)
	{
		// Must return if compromised as otherwise updating the reinforcement time will override the compromised time display.
		__camTransporterSnapshot = transporter;
		return;
	}
	const cargoUnits = enumCargo(transporter);
	const __CARGO_LENGTH = cargoUnits.length;
	if (!__CARGO_LENGTH)
	{
		setReinforcementTime(__camVictoryData.reinforcements, false);
		return;
	}
	const __SCALE = 10000;
	const __CARGO_FACTOR = 200; // Adjust to change the time gap between subsequent units in the cargo load.
	const __CARGO_SIZE_PENALTY = (__CARGO_FACTOR * __CARGO_LENGTH); // Larger cargo sizes spread out the timer a bit.
	const __MIN_TIME = 10; // Transporter will appear on map when less than ten seconds are remaining.
	const __MAX_TIME = __camVictoryData.reinforcements * 1.5;
	// Weight overall impacts baseline complexity scores.
	// Tier controls how much propulsions matter on the body (Tracked vs Wheels on Heavy body is much more sensitive to propulsion than Light body).
	const bodyWeights = [
		{statName: "CyborgLightBody", weight: 100, tier: 2000}, // Cyborg
		{statName: "Body4ABT", weight: 200, tier: 2000}, // Bug
		{statName: "Body1REC", weight: 600, tier: 2500}, // Viper
		{statName: "Body2SUP", weight: 1100, tier: 3000}, // Leopard
		{statName: "Body3MBT", weight: 1400, tier: 3500}, // Retaliation
		{statName: "Body8MBT", weight: 1800, tier: 4500}, // Scorpion
		{statName: "Body5REC", weight: 2300, tier: 5000}, // Cobra
		{statName: "Body6SUPP", weight: 2900, tier: 5500}, // Panther
		{statName: "Body7ABT", weight: 3300, tier: 6000}, // Retribution
		{statName: "Body12SUP", weight: 5000, tier: 9500}, // Mantis
		{statName: "Body11ABT", weight: 6000, tier: 10000}, // Python
		{statName: "Body9REC", weight: 7000, tier: 10500}, // Tiger
		{statName: "Body10MBT", weight: 8000, tier: 11000}, // Vengeance
	];
    const propWeights = [
		{statName: "CyborgLegs", weight: 0},
		{statName: "wheeled", weight: 0},
		{statName: "hover", weight: 800},
		{statName: "HalfTrack", weight: 1500},
		{statName: "V-Tol", weight: 2100},
		{statName: "tracked", weight: 3500},
	];
	let complexity = 0;
	const __EXTRA_UNITS = Math.min(__CARGO_LENGTH - 1, 4);
	const __SMALL_LOAD_DILUTION = 7000 + (__EXTRA_UNITS * 750); // Reduces impact of heavier units with small loadouts.
	const __DEFAULT_WEIGHT = 0;
	cargoUnits.forEach((unit) => {
		let bodyWeight =  __DEFAULT_WEIGHT;
		let tierWeight =  __DEFAULT_WEIGHT;
		let propWeight =  __DEFAULT_WEIGHT;
		let rookieReduction = __SCALE;
		for (let i = 0, len = bodyWeights.length; i < len; ++i)
		{
			if (unit.body.includes(bodyWeights[i].statName))
			{
				bodyWeight = bodyWeights[i].weight;
				tierWeight = bodyWeights[i].tier;
				break;
			}
		}
		for (let i = 0, len = propWeights.length; i < len; ++i)
		{
			if (unit.propulsion.includes(propWeights[i].statName))
			{
				propWeight = propWeights[i].weight;
				break;
			}
		}
		// Time reduction rewards for rookies and system units that can't gain rank like repairs or trucks.
		if (Math.floor(unit.experience) < camGetRankThreshold("green"))
		{
			if (bodyWeight <= bodyWeights.find(obj => obj.statName === "CyborgLightBody").weight)
			{
				rookieReduction = 5000;
			}
			else if (bodyWeight <= bodyWeights.find(obj => obj.statName === "Body3MBT").weight)
			{
				rookieReduction = 6000;
			}
			else if (bodyWeight <= bodyWeights.find(obj => obj.statName === "Body7ABT").weight)
			{
				rookieReduction = 7500;
			}
			else
			{
				rookieReduction = 9000;
			}
		}
		const __ADJUSTED_BODY_WEIGHT = Math.floor((bodyWeight * __SMALL_LOAD_DILUTION) / __SCALE);
		const __PROPULSION_TIERED_WEIGHT = Math.floor(Math.max(1, (propWeight * tierWeight)) / __SCALE);
		const __BASE_COMPLEXITY = Math.max(0, __ADJUSTED_BODY_WEIGHT + __PROPULSION_TIERED_WEIGHT + __CARGO_SIZE_PENALTY);
		complexity += Math.floor((__BASE_COMPLEXITY * rookieReduction) / __SCALE);
    });
	// Time gets scaled on the complexity of the entire cargo loadout against size.
	const __RESULT = Math.floor(Math.max(1, (__camVictoryData.reinforcements * complexity)) / (__CARGO_LENGTH * __SCALE));
	const __FINAL_RESULT = Math.min(Math.max(__RESULT, __MIN_TIME), __MAX_TIME); // Check if within the minimum or maximum time.
	__camTransporterTimeSnapshot = __FINAL_RESULT;
	setReinforcementTime(__FINAL_RESULT, false);
}
