import React from 'react';
import { cityImages, cityImage } from './cityImages.js';

export function CityImageCredit({ id }) {
    const photo = cityImage(id);
    if (!photo) return null;
    return <small className="city-credit">Photo de {photo.city} : <a href={photo.source} target="_blank" rel="noreferrer">{photo.author}</a> · <a href={photo.licenseUrl} target="_blank" rel="noreferrer">{photo.license}</a> · Cadrage adapté</small>;
}

export default function CityImagePicker({ value, onChange, disabled }) {
    return <fieldset className="city-picker" disabled={disabled}><legend>Photo de la ville</legend>
        <p>Choisissez une illustration pour votre hôtel. Il s’agit d’une vue de la ville, pas d’une photo de l’établissement.</p>
        <div className="city-options"><label className={`city-option city-none ${!cityImage(value) ? 'selected' : ''}`}><input type="radio" name="imageVille" value="none" checked={!cityImage(value)} onChange={() => onChange('none')}/><span>Sans photo</span></label>
            {cityImages.map(photo => <label key={photo.id} className={`city-option ${value === photo.id ? 'selected' : ''}`}><img src={photo.src} alt={`Vue de ${photo.city}`} loading="lazy" width="160" height="100"/><span><input type="radio" name="imageVille" value={photo.id} checked={value === photo.id} onChange={() => onChange(photo.id)}/>{photo.city}</span></label>)}
        </div><CityImageCredit id={value}/>
    </fieldset>;
}
