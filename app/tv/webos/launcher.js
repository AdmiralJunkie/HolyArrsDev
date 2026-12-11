// The webOS app's own page. It keeps the address of your HolyArrs and opens
// the TV app there (<address>/_app/tv/index.html). Plain old JavaScript on
// purpose: it runs from the TV itself, with no build step.
//
// On start with a saved address it shows "Opening HolyArrs" for a moment,
// with a Change server button, checks that HolyArrs answers by loading a
// tiny picture from it, then goes there, passing on what the TV's screen
// shows of HDR and Dolby Vision. Without an address, or when HolyArrs
// doesn't answer, it asks for the address.
(function () {
	'use strict';

	var SAVED = 'holyarrs.address';
	var WAIT = 1500; // how long Change server stays offered before opening
	var GIVE_UP = 10000; // how long to wait for HolyArrs to answer
	var BACK = 461;

	var opening = document.getElementById('opening');
	var form = document.getElementById('form');
	var openingAt = document.getElementById('opening-at');
	var change = document.getElementById('change');
	var address = document.getElementById('address');
	var problem = document.getElementById('problem');
	var connect = document.getElementById('connect');
	var timer = null;
	var checking = 0;

	function saved() {
		try {
			return localStorage.getItem(SAVED) || '';
		} catch (e) {
			return '';
		}
	}

	function save(a) {
		try {
			localStorage.setItem(SAVED, a);
		} catch (e) {
			// nothing kept: it asks again next time
		}
	}

	/** The address as typed, made whole: a scheme, no trailing slash, no TV app path. */
	function clean(raw) {
		var a = String(raw || '').replace(/^\s+|\s+$/g, '');
		if (!a) return '';
		if (!/^https?:\/\//i.test(a)) a = 'https://' + a;
		a = a.replace(/\/_app\/tv\/?.*$/, '').replace(/\/+$/, '');
		return a;
	}

	/** Calls done(true) when HolyArrs at a answers, done(false) when it doesn't in time. */
	function answers(a, done) {
		var mine = ++checking;
		var img = new Image();
		var over = false;
		var finish = function (ok) {
			if (over || mine !== checking) return;
			over = true;
			clearTimeout(t);
			done(ok);
		};
		var t = setTimeout(function () {
			finish(false);
		}, GIVE_UP);
		img.onload = function () {
			finish(true);
		};
		img.onerror = function () {
			finish(false);
		};
		img.src = a + '/_app/tv/ping.png?t=' + Date.now();
	}

	/** Asks the TV whether its screen shows HDR and Dolby Vision (as Jellyfin's own LG app does), then calls
	 *  done with the answers as an address part (?hdr=1&dv=1), or '' when the TV doesn't answer within a second.
	 *  The TV app can't always ask itself once it runs from HolyArrs, so the launcher passes them on. */
	function askTv(done) {
		var over = false;
		var finish = function (q) {
			if (over) return;
			over = true;
			clearTimeout(t);
			done(q);
		};
		var t = setTimeout(function () {
			finish('');
		}, 1000);
		try {
			var bridge = new window.PalmServiceBridge();
			bridge.onservicecallback = function (raw) {
				var c = {};
				try {
					c = JSON.parse(raw).configs || {};
				} catch (e) {
					finish('');
					return;
				}
				finish('?hdr=' + (c['tv.model.supportHDR'] === true ? 1 : 0) + '&dv=' + (c['tv.config.supportDolbyHDRContents'] === true ? 1 : 0));
			};
			bridge.call('luna://com.webos.service.config/getConfigs', JSON.stringify({ configNames: ['tv.model.supportHDR', 'tv.config.supportDolbyHDRContents'] }));
		} catch (e) {
			finish('');
		}
	}

	function go(a) {
		askTv(function (q) {
			window.location.replace(a + '/_app/tv/index.html' + q);
		});
	}

	function showForm(why) {
		clearTimeout(timer);
		checking++;
		opening.hidden = true;
		form.hidden = false;
		address.value = address.value || saved() || '';
		problem.hidden = !why;
		problem.textContent = why || '';
		connect.disabled = false;
		connect.textContent = 'Connect';
		address.focus();
	}

	function showOpening(a) {
		form.hidden = true;
		opening.hidden = false;
		openingAt.textContent = a.replace(/^https?:\/\//, '');
		change.focus();
		timer = setTimeout(function () {
			answers(a, function (ok) {
				if (ok) go(a);
				else showForm("Couldn't reach HolyArrs at " + a + '. Check the address and that HolyArrs is running.');
			});
		}, WAIT);
	}

	function tryConnect() {
		var a = clean(address.value);
		if (!a) {
			showForm('Type the address first.');
			return;
		}
		address.value = a;
		connect.disabled = true;
		connect.textContent = 'Connecting…';
		problem.hidden = true;
		answers(a, function (ok) {
			if (ok) {
				save(a);
				go(a);
			} else {
				showForm("Couldn't reach HolyArrs at " + a + '. Check the address and that HolyArrs is running.');
			}
		});
	}

	change.addEventListener('click', function () {
		showForm('');
	});
	connect.addEventListener('click', tryConnect);
	address.addEventListener('keydown', function (e) {
		if (e.keyCode === 13) {
			e.preventDefault();
			tryConnect();
		}
	});

	document.addEventListener('keydown', function (e) {
		var k = e.keyCode;
		if (!form.hidden && (k === 38 || k === 40)) {
			// Up and Down move between the box and Connect.
			e.preventDefault();
			if (document.activeElement === address) connect.focus();
			else address.focus();
		} else if (k === BACK || k === 27) {
			e.preventDefault();
			if (!form.hidden && saved()) showOpening(saved());
			else window.close();
		}
	});

	var a = saved();
	if (a) showOpening(a);
	else showForm('');
})();
