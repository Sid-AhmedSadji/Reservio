import { useEffect, useState } from 'react';
import { request } from '../../shared/api.js';

export default function useCatalogueSearch(enabled, query, zone, catalogue) {
    const [state, setState] = useState({ rows: [], loading: true, error: '' });
    useEffect(() => {
        if (!enabled) return;
        let active = true;
        setState({ rows: [], loading: true, error: '' });
        const timer = setTimeout(async () => {
            try {
                const params = new URLSearchParams({ q: query.trim(), zone: zone.trim() });
                const rows = await request(`catalogue?${params}`);
                if (active) setState({ rows, loading: false, error: '' });
            } catch (error) {
                if (active) setState({ rows: [], loading: false, error: error.message });
            }
        }, 300);
        return () => { active = false; clearTimeout(timer); };
    }, [enabled, query, zone, catalogue]);
    return state;
}
