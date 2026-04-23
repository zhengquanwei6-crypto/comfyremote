import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import type { Me } from '@comfyremote/shared';

import { CurrentUser } from '../auth/auth.decorators';
import { FavoriteService } from './favorite.service';

@Controller('workflows')
export class FavoriteController {
  constructor(private readonly favorites: FavoriteService) {}

  @Post(':id/favorite')
  @HttpCode(HttpStatus.NO_CONTENT)
  async add(
    @Param('id') id: string,
    @CurrentUser() user: Me,
  ): Promise<void> {
    await this.favorites.addFavorite(user.id, id);
  }

  @Delete(':id/favorite')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: Me,
  ): Promise<void> {
    await this.favorites.removeFavorite(user.id, id);
  }

  @Get('favorites')
  async list(
    @CurrentUser() user: Me,
  ): Promise<{ favoriteIds: string[] }> {
    const ids = await this.favorites.getFavoriteIds(user.id);
    return { favoriteIds: Array.from(ids) };
  }
}
