import unittest
from dataclasses import replace

import numpy as np

from main import (
    FISSION_CHARGE_SECONDS,
    FISSION_COMPRESSION_SECONDS,
    FISSION_SEPARATION_SECONDS,
    FISSION_TOTAL_SECONDS,
    MATERIAL_SELECTION_CODES,
    REASSEMBLY_SECONDS,
    _advance_fission_animation,
    _apply_action,
    _atom_render_states,
    _bottom_hud_lines,
    _fission_particle_states,
    _inject_electron,
    _mobile_action_name,
    _new_element_state,
    _particle_status_counts,
    _publish_mobile_overlay,
    _quick_select_state,
    _trigger_fission,
)
from gesture_tracker import GestureKind
from hologram_renderer import HologramRenderer, HologramRenderState
from mobile_server import MobileBridge, MobileControlEvent
from physics_engine import fission_particle_identities, simulate_u235_fission


class HudEventTests(unittest.TestCase):
    def test_mobile_material_codes_select_expected_matter(self):
        expected = {
            1: "Water (H2O)",
            2: "Phone materials (Si/Li proxy)",
            3: "Silicon dioxide (SiO2)",
            4: "Cellulose (C6H10O5)",
            5: "Iron-56 (Fe)",
            6: "Copper (Cu)",
            7: "Uranium-235 (U-235)",
            8: "Carbon-12 (C)",
        }
        for code, label in expected.items():
            with self.subTest(code=code):
                state = _quick_select_state(MATERIAL_SELECTION_CODES[code])
                bridge = MobileBridge()
                _publish_mobile_overlay(bridge, state)
                payload = bridge.overlay_snapshot()["payload"]
                self.assertEqual(payload["matter_label"], label)
                self.assertGreater(payload["mass_u"], 0)

    def test_electron_injection_updates_charge_shell_and_energy(self):
        state = _inject_electron(_new_element_state("Cl"))

        self.assertEqual(state.electron_count, 18)
        self.assertEqual(state.injected_shell, 3)
        self.assertEqual(state.energy_ev, 3.613)
        self.assertIn("3p electron", state.reaction_telemetry)
        self.assertIn("Charge: -1e", state.reaction_telemetry)

    def test_fission_products_publish_only_after_separation_completes(self):
        uranium = replace(
            _quick_select_state("U-235"),
            selected_particle="neutron",
        )
        state = _trigger_fission(uranium, audio=None)
        bridge = MobileBridge()
        _publish_mobile_overlay(bridge, state)
        payload = bridge.overlay_snapshot()["payload"]

        self.assertEqual(payload["fission_products"], [])
        self.assertEqual(payload["fission_phase"], "charging")
        self.assertIsNotNone(state.fission_event)
        self.assertEqual(
            payload["fission_reaction"],
            simulate_u235_fission("U", 235, "neutron").reaction_name,
        )
        self.assertEqual(payload["active_particle_tracks_total"], 1)
        self.assertEqual(payload["active_particle_tracks"][0]["id"], "N-144")
        self.assertEqual(payload["active_particle_tracks"][0]["type"], "neutron")
        self.assertEqual(payload["active_particle_tracks"][0]["state"], "MOVING")
        self.assertEqual(payload["activity_history"][-1], state.status_lines[0])

        state = _advance_fission_animation(state, FISSION_TOTAL_SECONDS + 0.01)
        _publish_mobile_overlay(bridge, state)
        payload = bridge.overlay_snapshot()["payload"]
        self.assertEqual(
            payload["fission_products"],
            [
                {"symbol": "Ba", "mass_number": 141},
                {"symbol": "Kr", "mass_number": 92},
            ],
        )
        self.assertEqual(payload["fission_phase"], "completed")
        self.assertEqual(payload["particle_status_counts"]["SEPARATED"], 3)
        self.assertEqual(payload["active_particle_tracks_total"], 3)

    def test_fission_tracks_unique_nucleons_and_separates_three_neutrons(self):
        uranium = replace(
            _quick_select_state("U-235"),
            selected_particle="neutron",
        )
        state = _trigger_fission(uranium, audio=None)
        particles = _fission_particle_states(state)

        self.assertEqual(len(particles), 236)
        self.assertEqual(len({particle.particle_id for particle in particles}), 236)
        self.assertEqual(
            sum(particle.particle_type == "proton" for particle in particles),
            92,
        )
        self.assertEqual(
            sum(particle.particle_type == "neutron" for particle in particles),
            144,
        )
        self.assertEqual(
            next(particle for particle in particles if particle.particle_id == "N-144").state,
            "MOVING",
        )
        self.assertEqual(
            len(
                [
                    particle
                    for particle in particles
                    if particle.state == "ATTACHED"
                ]
            ),
            235,
        )
        self.assertIn(
            "FISSION INITIATED",
            _bottom_hud_lines(state, particles)[0],
        )

        state = _advance_fission_animation(
            state,
            FISSION_CHARGE_SECONDS + 0.01,
        )
        self.assertEqual(state.fission_phase, "compressing")
        particles = _fission_particle_states(state)
        self.assertIn(
            "NUCLEUS COMPRESSING",
            _bottom_hud_lines(state, particles)[0],
        )
        state = _advance_fission_animation(
            state,
            FISSION_COMPRESSION_SECONDS + 0.01,
        )
        self.assertEqual(state.fission_phase, "separating")
        particles = _fission_particle_states(state)
        self.assertIn(
            "PARTICLES SEPARATING",
            _bottom_hud_lines(state, particles)[0],
        )
        state = _advance_fission_animation(
            state,
            FISSION_SEPARATION_SECONDS,
        )
        particles = _fission_particle_states(state)
        counts = _particle_status_counts(particles)
        separated_ids = {
            particle.particle_id
            for particle in particles
            if particle.state == "SEPARATED"
        }

        self.assertEqual(state.fission_phase, "completed")
        self.assertEqual(counts["ATTACHED"], 233)
        self.assertEqual(separated_ids, {"N-142", "N-143", "N-144"})
        self.assertIn("SPLIT COMPLETED", _bottom_hud_lines(state, particles)[0])
        self.assertIn("p:92 | n:144", _bottom_hud_lines(state, particles)[1])
        self.assertIn("N-142:neutron", _bottom_hud_lines(state, particles)[1])
        self.assertIn(
            "Particle separation started.",
            state.activity_history,
        )
        self.assertIn(
            "Fission separation animation completed.",
            state.activity_history,
        )

    def test_completed_fission_reassembles_to_uranium_and_particle_tracks_render(self):
        uranium = replace(
            _quick_select_state("U-235"),
            selected_particle="neutron",
        )
        state = _trigger_fission(uranium, audio=None)
        state = _advance_fission_animation(state, FISSION_TOTAL_SECONDS + 0.01)
        frame = np.zeros((240, 320, 3), dtype=np.uint8)
        active_particles = _fission_particle_states(state)
        active_output = HologramRenderer().render(
            frame,
            HologramRenderState(
                atoms=_atom_render_states(state, 0.0),
                fission_phase=state.fission_phase,
                fission_progress=state.fission_progress,
                particles=active_particles,
                bottom_hud_lines=_bottom_hud_lines(state, active_particles),
            ),
        )
        self.assertEqual(active_output.shape, frame.shape)
        self.assertGreater(int(active_output.sum()), 0)

        state = _apply_action(state, "reassemble", 0.0, audio=None)
        state = _advance_fission_animation(
            state,
            REASSEMBLY_SECONDS / 2,
        )
        self.assertEqual(state.fission_progress, 0.5)
        self.assertIn(
            "REASSEMBLING 50%",
            _bottom_hud_lines(state, _fission_particle_states(state))[0],
        )
        state = _advance_fission_animation(
            state,
            REASSEMBLY_SECONDS / 2,
        )
        particles = _fission_particle_states(state)
        counts = _particle_status_counts(particles)

        self.assertEqual(state.fission_phase, "restored")
        self.assertEqual((state.symbol, state.mass_number), ("U", 235))
        self.assertEqual(state.fission_products, ())
        self.assertEqual(counts["ATTACHED"], 235)
        self.assertEqual(counts["SEPARATED"], 1)

        output = HologramRenderer().render(
            frame,
            HologramRenderState(
                atoms=_atom_render_states(state, 0.0),
                fission_phase=state.fission_phase,
                fission_progress=state.fission_progress,
                particles=particles,
                bottom_hud_lines=_bottom_hud_lines(state, particles),
            ),
        )
        self.assertEqual(output.shape, frame.shape)
        self.assertGreater(int(output.sum()), 0)

    def test_particle_manifest_matches_supported_reaction_and_rejects_mismatch(self):
        event = simulate_u235_fission("U", 235, "neutron")
        particles = fission_particle_identities(event)

        self.assertEqual(len(particles), 236)
        self.assertEqual(len({particle.particle_id for particle in particles}), 236)
        particle_counts = {
            "proton": sum(particle.particle_type == "proton" for particle in particles),
            "neutron": sum(particle.particle_type == "neutron" for particle in particles),
        }
        self.assertEqual(
            particle_counts,
            {"proton": 92, "neutron": 144},
        )
        self.assertEqual(
            sum(particle.initial_state == "PROJECTILE" for particle in particles),
            1,
        )
        self.assertEqual(
            sum(particle.final_state == "Ba-141" for particle in particles),
            141,
        )
        self.assertEqual(
            sum(particle.final_state == "Kr-92" for particle in particles),
            92,
        )
        self.assertEqual(
            sum(particle.final_state == "SEPARATED" for particle in particles),
            3,
        )

        with self.assertRaisesRegex(ValueError, "emitted-neutron count"):
            fission_particle_identities(replace(event, emitted_neutrons=2))

    def test_existing_accelerator_and_merge_gesture_meanings_are_preserved(self):
        uranium = replace(
            _quick_select_state("U-235"),
            selected_particle="neutron",
        )
        fired = _apply_action(
            uranium,
            GestureKind.SLINGSHOT_FIRE.value,
            0.0,
            audio=None,
        )
        self.assertEqual(fired.fission_phase, "idle")
        self.assertIn("Accelerator: neutron", fired.reaction_telemetry)

        completed = _advance_fission_animation(
            _trigger_fission(uranium, audio=None),
            FISSION_TOTAL_SECONDS + 0.01,
        )
        merged = _apply_action(
            completed,
            GestureKind.CLAP_MERGE.value,
            0.0,
            audio=None,
        )
        self.assertEqual(merged.matter_label, "Sodium chloride (NaCl)")
        self.assertEqual(merged.fission_phase, "idle")
        self.assertIsNone(merged.fission_event)

    def test_unsupported_isotope_does_not_start_a_success_shaped_animation(self):
        uranium_238 = replace(
            _quick_select_state("U-235"),
            mass_number=238,
            selected_particle="neutron",
        )
        state = _trigger_fission(uranium_238, audio=None)

        self.assertEqual(state.fission_phase, "idle")
        self.assertIsNone(state.fission_event)
        self.assertEqual(state.fission_products, ())
        self.assertIn("Fission needs Uranium-235", state.status_lines[0])

    def test_new_mobile_events_are_accepted_by_bridge(self):
        bridge = MobileBridge()
        bridge.submit_control(MobileControlEvent("select_material", value=7))
        bridge.submit_control(MobileControlEvent("inject_electron"))
        bridge.submit_control(MobileControlEvent("trigger_fission"))
        bridge.submit_control(MobileControlEvent("reassemble"))

        self.assertEqual(bridge.take_control().event, "select_material")
        self.assertEqual(bridge.take_control().event, "inject_electron")
        self.assertEqual(bridge.take_control().event, "trigger_fission")
        self.assertEqual(bridge.take_control().event, "reassemble")
        self.assertEqual(_mobile_action_name("reassemble"), "reassemble")


if __name__ == "__main__":
    unittest.main()
