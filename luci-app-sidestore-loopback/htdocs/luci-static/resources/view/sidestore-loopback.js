'use strict';
'require view';
'require form';
'require fs';
'require rpc';
'require ui';
'require uci';
'require poll';
'require tools.widgets as widgets';

var HELPER = '/usr/sbin/sidestore-loopback';
var INIT = 'sidestore-loopback';

var callInitAction = rpc.declare({
	object: 'rc',
	method: 'init',
	params: [ 'name', 'action' ],
	reject: true
});

function parseStatus(text) {
	var result = {};
	(text || '').split('\n').forEach(function(line) {
		var pos = line.indexOf('=');
		if (pos > 0)
			result[line.substring(0, pos)] = line.substring(pos + 1);
	});
	return result;
}

function statusRow(label, value) {
	return E('tr', {}, [
		E('th', { 'style': 'text-align:left; padding:.35em 1.5em .35em 0;' }, label),
		E('td', { 'style': 'padding:.35em 0;' }, value)
	]);
}

function formatBytes(value) {
	var bytes = Number(value || 0);
	if (bytes >= 1073741824)
		return (bytes / 1073741824).toFixed(2) + ' GiB';
	if (bytes >= 1048576)
		return (bytes / 1048576).toFixed(2) + ' MiB';
	if (bytes >= 1024)
		return (bytes / 1024).toFixed(2) + ' KiB';
	return bytes + ' B';
}

return view.extend({
	handleAction: function(action) {
		return callInitAction(INIT, action).then(function() {
			window.location.reload();
		}).catch(function(err) {
			ui.addNotification(null, E('p', {}, err.message || String(err)), 'error');
		});
	},

	load: function() {
		return Promise.all([
			L.resolveDefault(fs.exec(HELPER, [ 'status' ]), { stdout: '' }),
			L.resolveDefault(fs.exec(HELPER, [ 'logs', '200' ]), { stdout: '' }),
			uci.load('sidestore_loopback')
		]);
	},

	render: function(data) {
		var status = parseStatus(data[0] && data[0].stdout);
		var initialLogs = (data[1] && data[1].stdout) || '';
		var m, s, o;

		m = new form.Map('sidestore_loopback', _('SideStore Loopback'),
			_('Reflect SideStore loopback packets on this router. This replaces StosVPN, LocalDevVPN or the SideStore WireGuard tunnel while the iOS device is on this LAN; it does not sign apps or handle Apple accounts.'));

		s = m.section(form.NamedSection, 'global', 'global', _('Settings'));

		o = s.option(form.Flag, 'enabled', _('Enable loopback'));
		o.description = _('Install the nftables reflection rule. In SideStore Connection Config, disable Use Local VPN. Also disable StosVPN, LocalDevVPN and other SideStore VPN tunnels on the iOS device to avoid routing conflicts.');
		o.default = '1';
		o.rmempty = false;

		o = s.option(widgets.NetworkSelect, 'network', _('Allowed networks'));
		o.description = _('Only packets entering through these OpenWrt networks are reflected. The default lan setting prevents WAN-side triggering.');
		o.multiple = true;
		o.nocreate = true;
		o.rmempty = false;
		o.default = 'lan';

		o = s.option(form.Value, 'fake_ip', _('SideStore virtual address'));
		o.description = _('Keep 10.7.0.1 unless your SideStore version explicitly uses a different loopback address.');
		o.datatype = 'ip4addr';
		o.default = '10.7.0.1';
		o.rmempty = false;

		o = s.option(form.Flag, 'log_enabled', _('Record loopback activity'));
		o.description = _('Write sampled packet headers to the OpenWrt in-memory system log. No Apple ID, app content or payload is recorded.');
		o.default = '1';

		o = s.option(form.Value, 'log_rate', _('Maximum log entries per minute'));
		o.description = _('Rate limit prevents log flooding during refreshes. Allowed range: 1–1000.');
		o.datatype = 'range(1,1000)';
		o.default = '30';
		o.rmempty = false;
		o.depends('log_enabled', '1');

		var active = status.active === '1';
		var stateText = active ? _('Active') : _('Inactive');
		var stateNode = E('strong', { 'style': 'color:' + (active ? '#2b7a2b' : '#a33') }, stateText);
		var packetsNode = E('span', {}, status.packets || '0');
		var bytesNode = E('span', {}, formatBytes(status.bytes));
		var statusSection = E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, _('Runtime status')),
			E('table', { 'class': 'table', 'style': 'width:auto; margin-bottom:1em;' }, [
				statusRow(_('Rule status'), stateNode),
				statusRow(_('Virtual address'), status.fake_ip || '10.7.0.1'),
				statusRow(_('Networks / devices'), (status.networks || 'lan') + ' / ' + (status.devices || _('Unavailable'))),
				statusRow(_('Reflected packets'), packetsNode),
				statusRow(_('Reflected traffic'), bytesNode),
				statusRow(_('Autostart'), status.autostart === '1' ? _('Enabled') : _('Disabled')),
				statusRow(_('Package version'), status.version || _('Unknown'))
			]),
			E('div', { 'style': 'display:flex; flex-wrap:wrap; gap:.5em;' }, [
				E('button', { 'class': 'cbi-button cbi-button-apply', 'click': L.bind(this.handleAction, this, 'restart') }, _('Restart rules')),
				E('button', { 'class': 'cbi-button cbi-button-reset', 'click': L.bind(this.handleAction, this, 'stop') }, _('Stop rules')),
				E('button', {
					'class': 'cbi-button cbi-button-action',
					'click': L.bind(this.handleAction, this, status.autostart === '1' ? 'disable' : 'enable')
				}, status.autostart === '1' ? _('Disable autostart') : _('Enable autostart'))
			])
		]);

		var logPre = E('pre', {
			'id': 'sslp-log-records',
			'style': 'max-height:32em; overflow:auto; padding:1em; background:#1d1f21; color:#eee; white-space:pre-wrap; word-break:break-word;'
		}, initialLogs || _('No loopback records yet. Enable logging, then refresh an app in SideStore and press Refresh records.'));

		var currentLogs = initialLogs;
		var refreshing = false;
		var autoRefresh = true;
		var filterInput = E('input', {
			'type': 'text',
			'placeholder': _('Filter IP or protocol'),
			'style': 'margin-left:.5em; max-width:16em;',
			'input': function() { updateLogView(false); }
		});

		function updateLogView(scroll) {
			var query = filterInput.value.trim().toLowerCase();
			var lines = currentLogs.split('\n').filter(function(line) {
				return line && (!query || line.toLowerCase().indexOf(query) >= 0);
			});
			logPre.textContent = lines.length ? lines.join('\n') : (query ? _('No matching records.') : _('No loopback records yet.'));
			if (scroll)
				logPre.scrollTop = logPre.scrollHeight;
		}

		function refreshRecords(ev) {
			var manual = !!ev;
			if (manual)
				ev.preventDefault();
			if (refreshing)
				return Promise.resolve();
			refreshing = true;
			refreshButton.disabled = true;
			return Promise.all([
				fs.exec(HELPER, [ 'logs', '500' ]),
				fs.exec(HELPER, [ 'status' ])
			]).then(function(results) {
				currentLogs = results[0].stdout || '';
				var latest = parseStatus(results[1].stdout);
				var isActive = latest.active === '1';
				stateNode.textContent = isActive ? _('Active') : _('Inactive');
				stateNode.style.color = isActive ? '#2b7a2b' : '#a33';
				packetsNode.textContent = latest.packets || '0';
				bytesNode.textContent = formatBytes(latest.bytes);
				updateLogView(manual || logPre.scrollHeight - logPre.scrollTop - logPre.clientHeight < 40);
			}).catch(function(err) {
				if (manual)
					ui.addNotification(null, E('p', {}, err.message || String(err)), 'error');
			}).finally(function() {
				refreshing = false;
				refreshButton.disabled = false;
			});
		}

		var refreshButton = E('button', {
			'class': 'cbi-button cbi-button-action',
			'click': refreshRecords
		}, _('Refresh records'));
		var autoButton = E('button', {
			'class': 'cbi-button cbi-button-action',
			'style': 'margin-left:.5em;',
			'click': function(ev) {
				ev.preventDefault();
				autoRefresh = !autoRefresh;
				autoButton.textContent = autoRefresh ? _('Auto refresh: on') : _('Auto refresh: off');
			}
		}, _('Auto refresh: on'));

		var logsSection = E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, _('Loopback records')),
			E('p', {}, _('Latest sampled kernel log entries (up to 500 lines). Records disappear after a reboot or when the system log ring buffer wraps; this view is for diagnostics, not a complete audit.')),
			E('p', {}, [ refreshButton, autoButton, filterInput ]),
			logPre
		]);

		return m.render().then(function(formNode) {
			poll.add(function() {
				return autoRefresh ? refreshRecords() : Promise.resolve();
			}, 5);
			return E([], [ formNode, statusSection, logsSection ]);
		});
	}
});
