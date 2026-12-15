import { ZComponent, ContextManager, Observable, Animation, Layer, LayerClip, Event, ConstructorForComponent } from "@zcomponent/core";

import { DefaultCookieConsent as DefaultCookieConsent_0 } from "@zcomponent/core/lib/components/DefaultCookieConsent";
import { DefaultEnvironment as DefaultEnvironment_1 } from "@zcomponent/three/lib/components/environments/DefaultEnvironment";
import { DefaultLoader as DefaultLoader_2 } from "@zcomponent/core/lib/components/DefaultLoader";
import { Group as Group_3 } from "@zcomponent/three/lib/components/Group";
import { DirectionalLight as DirectionalLight_4 } from "@zcomponent/three/lib/components/lights/DirectionalLight";
import { GroundAnchorGroup as GroundAnchorGroup_5 } from "@zcomponent/zappar-three/lib/components/anchorgroups/GroundAnchorGroup";
import { ShadowPlane as ShadowPlane_6 } from "@zcomponent/three/lib/components/meshes/ShadowPlane";
import { UserPlacementAnchorGroup as UserPlacementAnchorGroup_7 } from "@zcomponent/zappar-three/lib/components/anchorgroups/UserPlacementAnchorGroup";
import { WorldTracker as WorldTracker_8 } from "@zcomponent/zappar-three/lib/components/trackers/WorldTracker";
import { ZapparCamera as ZapparCamera_9 } from "@zcomponent/zappar-three/lib/components/cameras/Camera";
import { Image as Image_10 } from "@zcomponent/three/lib/components/Image";
import { GLTF as GLTF_11 } from "@zcomponent/three/lib/components/models/GLTF";

interface ConstructorProps {

}

/**
* @zcomponent
* @zicon zcomponent
* @ztag zcomponent
*/
declare class Comp extends ZComponent {

	constructor(contextManager: ContextManager, constructorProps: ConstructorProps);

	nodes: {
		DefaultCookieConsent: DefaultCookieConsent_0 & {
			behaviors: {

			}
		},
		DefaultEnvironment: DefaultEnvironment_1 & {
			behaviors: {

			}
		},
		DefaultLoader: DefaultLoader_2 & {
			behaviors: {

			}
		},
		Defaults: Group_3 & {
			behaviors: {

			}
		},
		DirectionalLight: DirectionalLight_4 & {
			behaviors: {

			}
		},
		Game_10_Placeholder_: Group_3 & {
			behaviors: {

			}
		},
		Game_5_Placeholder_: Group_3 & {
			behaviors: {

			}
		},
		Game_6_Placeholder: Group_3 & {
			behaviors: {

			}
		},
		Game_7_Placeholder_: Group_3 & {
			behaviors: {

			}
		},
		Game_8_FeedTheMaster: Group_3 & {
			behaviors: {

			}
		},
		Game_9_Placeholder_: Group_3 & {
			behaviors: {

			}
		},
		Ground_Anchor: GroundAnchorGroup_5 & {
			behaviors: {

			}
		},
		ShadowPlane: ShadowPlane_6 & {
			behaviors: {

			}
		},
		UserPlacementAnchorGroup: UserPlacementAnchorGroup_7 & {
			behaviors: {

			}
		},
		WorldTracker: WorldTracker_8 & {
			behaviors: {

			}
		},
		ZapparCamera: ZapparCamera_9 & {
			behaviors: {

			}
		},
		dif1_png: Image_10 & {
			behaviors: {

			}
		},
		dif2_png: Image_10 & {
			behaviors: {

			}
		},
		dif3_png: Image_10 & {
			behaviors: {

			}
		},
		dif4_png: Image_10 & {
			behaviors: {

			}
		},
		dif5_png: Image_10 & {
			behaviors: {

			}
		},
		dif6_png: Image_10 & {
			behaviors: {

			}
		},
		lantern_glb: GLTF_11 & {
			behaviors: {

			}
		},
		master_glb: GLTF_11 & {
			behaviors: {

			}
		},
		original_png: Image_10 & {
			behaviors: {

			}
		},
		shurikens_choosen_glb: GLTF_11 & {
			behaviors: {

			}
		},
		sushi_glb: GLTF_11 & {
			behaviors: {

			}
		},
		target_1_glb: GLTF_11 & {
			behaviors: {

			}
		},
		Game_1_Simon: Group_3 & {
			behaviors: {

			}
		},
		Game_2_ShurikenThrow: Group_3 & {
			behaviors: {

			}
		},
		Game_3_DifferenceSpot: Group_3 & {
			behaviors: {

			}
		},
	};

	animation: Animation & { layers: {

	}};

	/**
	 * The position, in 3D space, of this node relative to its parent. The three elements of the array correspond to the `x`, `y`, and `z` components of position.
	 * 
	 * @zprop
	 * @zdefault [0,0,0]
	 * @zgroup Transform
	 * @zgrouppriority 10
	 */
	public position: Observable<[x: number, y: number, z: number]>;

	/**
	 * The rotation, in three dimensions, of this node relative to its parent. The three elements of the array correspond to Euler angles - yaw, pitch and roll.
	 * 
	 * @zprop
	 * @zdefault [0,0,0]
	 * @zgroup Transform
	 * @zgrouppriority 10
	 */
	public rotation: Observable<[x: number, y: number, z: number]>;

	/**
	 * The scale, in three dimensions, of this node relative to its parent. The three elements of the array correspond to scales in the the `x`, `y`, and `z` axis.
	 * 
	 * @zprop
	 * @zdefault [1,1,1]
	 * @zgroup Transform
	 * @zgrouppriority 10
	 */
	public scale: Observable<[x: number, y: number, z: number]>;

	/**
	 * Determines if this object and its children are rendered to the screen.
	 * 
	 * @zprop
	 * @zdefault true
	 * @zgroup Appearance
	 * @zgrouppriority 11
	 */
	public visible: Observable<boolean>;
}

export default Comp;
